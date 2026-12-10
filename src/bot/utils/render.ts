import type { InlineKeyboardMarkup, ReplyKeyboardMarkup, ReplyKeyboardRemove } from 'telegraf/types';
import { BotContext } from '../bot.types';
import { isNotModified, isTelegramError } from './telegram-errors';

export interface View {
  text: string;
  keyboard?: InlineKeyboardMarkup;
  /** Telegram file_id of a photo; when set, the view is sent as a photo with caption. */
  photo?: string | null;
}

const NO_PREVIEW = { is_disabled: true } as const;

/**
 * Show a view with minimum noise: when triggered by an inline button, the existing message is
 * edited in place (text→text, photo→photo); otherwise a new message is sent. Switching between
 * photo and text deletes the old message, because Telegram cannot convert one into the other.
 */
export async function render(ctx: BotContext, view: View): Promise<void> {
  const message = ctx.callbackQuery?.message;
  if (message) {
    const hasPhoto = 'photo' in message && Array.isArray(message.photo);
    try {
      if (!view.photo && !hasPhoto) {
        await ctx.editMessageText(view.text, {
          parse_mode: 'HTML',
          reply_markup: view.keyboard,
          link_preview_options: NO_PREVIEW,
        });
        return;
      }
      if (view.photo && hasPhoto) {
        await ctx.editMessageMedia(
          { type: 'photo', media: view.photo, caption: view.text, parse_mode: 'HTML' },
          { reply_markup: view.keyboard },
        );
        return;
      }
    } catch (err) {
      if (isNotModified(err)) return;
      if (!isTelegramError(err)) throw err;
      // e.g. message too old to edit: fall through and send a fresh one
    }
    await ctx.deleteMessage().catch(() => undefined);
  }
  await send(ctx, view);
}

/** Always send a new message (photo falls back to text when the file_id is no longer valid). */
export async function send(ctx: BotContext, view: View): Promise<void> {
  if (view.photo) {
    try {
      await ctx.replyWithPhoto(view.photo, { caption: view.text, parse_mode: 'HTML', reply_markup: view.keyboard });
      return;
    } catch (err) {
      if (!isTelegramError(err) || err.code !== 400) throw err;
    }
  }
  await ctx.reply(view.text, { parse_mode: 'HTML', reply_markup: view.keyboard, link_preview_options: NO_PREVIEW });
}

/** Send an HTML message with a reply keyboard (main menus, input prompts). */
export async function replyWithKeyboard(
  ctx: BotContext,
  text: string,
  keyboard: { reply_markup: ReplyKeyboardMarkup | ReplyKeyboardRemove } | ReplyKeyboardRemove,
): Promise<void> {
  const reply_markup = 'reply_markup' in keyboard ? keyboard.reply_markup : keyboard;
  await ctx.reply(text, { parse_mode: 'HTML', reply_markup, link_preview_options: NO_PREVIEW });
}

/** Remove the inline keyboard of the message that triggered the callback (ignore failures). */
export async function clearInlineKeyboard(ctx: BotContext): Promise<void> {
  if (!ctx.callbackQuery?.message) return;
  await ctx.editMessageReplyMarkup(undefined).catch(() => undefined);
}

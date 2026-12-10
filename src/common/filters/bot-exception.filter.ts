import { Logger } from '@nestjs/common';
import type { MiddlewareFn } from 'telegraf';
import { domainErrorMessage } from '../../bot/i18n/errors';
import { T } from '../../bot/i18n/uz';
import { BotContext } from '../../bot/bot.types';
import { isNotModified, isStaleCallback, isUserUnreachable } from '../../bot/utils/telegram-errors';
import { isDomainError } from '../errors/domain-error';
import { safeErrorSerializer } from '../utils/log-redact';

/** Convert HTML message text into plain text for callback-query alerts (max 200 chars). */
export function toPlainAlert(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .slice(0, 200);
}

/**
 * Outermost bot middleware: every error ends here. Business errors become friendly Uzbek
 * messages; unexpected errors are logged (secrets scrubbed, no message contents) and the user
 * sees a generic message. Telegram "noise" errors are swallowed.
 */
export function botErrorBoundary(logger: Logger): MiddlewareFn<BotContext> {
  return async (ctx, next) => {
    try {
      await next();
    } catch (err) {
      await handleBotError(err, ctx, logger);
    }
  };
}

export async function handleBotError(err: unknown, ctx: BotContext, logger: Logger): Promise<void> {
  let text: string;
  if (isDomainError(err)) {
    text = domainErrorMessage(err);
  } else if (isNotModified(err) || isStaleCallback(err)) {
    return;
  } else if (isUserUnreachable(err)) {
    logger.warn({ updateId: ctx.update?.update_id }, 'User unreachable (blocked bot?)');
    return;
  } else {
    logger.error(
      { err: safeErrorSerializer(err), updateId: ctx.update?.update_id, updateType: ctx.updateType },
      'Unhandled bot error',
    );
    text = T.genericError;
  }

  try {
    if (ctx.callbackQuery) {
      try {
        await ctx.answerCbQuery(toPlainAlert(text), { show_alert: true });
        return;
      } catch {
        // already answered — fall back to a normal message
      }
    }
    if (ctx.chat) await ctx.reply(text, { parse_mode: 'HTML' });
  } catch (replyErr) {
    logger.warn({ err: safeErrorSerializer(replyErr) }, 'Failed to deliver error message');
  }
}

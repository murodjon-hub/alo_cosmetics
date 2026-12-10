import type { Telegraf } from 'telegraf';
import { BotContext } from '../bot.types';

export type Bot = Telegraf<BotContext>;

/** Telegram handlers translate updates into service calls; they contain no business rules. */
export interface BotHandler {
  register(bot: Bot): void;
}

/** ctx.match for bot.action(RegExp) handlers. */
export function matchOf(ctx: BotContext): RegExpExecArray {
  const match = (ctx as BotContext & { match?: RegExpExecArray }).match;
  if (!match) throw new Error('Handler expected a RegExp match');
  return match;
}

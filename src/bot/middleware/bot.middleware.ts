import type { MiddlewareFn } from 'telegraf';
import { User } from '@prisma/client';
import { AdminPolicy } from '../../common/guards/admin-policy.service';
import { UsersService } from '../../modules/users/users.service';
import { BotContext } from '../bot.types';
import { T } from '../i18n/uz';
import { RateLimitService } from '../services/rate-limit.service';

/** Ignore everything outside private chats (groups/channels). */
export function privateChatsOnly(): MiddlewareFn<BotContext> {
  return async (ctx, next) => {
    if (ctx.chat && ctx.chat.type !== 'private') return;
    if (!ctx.from || ctx.from.is_bot) return;
    await next();
  };
}

/** Per-user flood protection over all updates. */
export function floodGuard(rateLimit: RateLimitService): MiddlewareFn<BotContext> {
  return async (ctx, next) => {
    if (!ctx.from) return;
    if (!rateLimit.allow('update', ctx.from.id)) {
      if (ctx.callbackQuery) await ctx.answerCbQuery(T.tooFast).catch(() => undefined);
      return;
    }
    await next();
  };
}

/**
 * Callback queries:
 *  - identical presses (same user + same data) within DEDUP_MS are dropped (double taps);
 *  - callbacks of one user are processed one at a time;
 *  - every query is answered exactly once, so Telegram's loading spinner always stops.
 */
const DEDUP_MS = 1500;

export function callbackGuard(rateLimit: RateLimitService): MiddlewareFn<BotContext> {
  const recent = new Map<string, number>();
  return async (ctx, next) => {
    const query = ctx.callbackQuery;
    if (!query || !ctx.from) return next();
    const data = 'data' in query ? query.data : '';
    // Same button on the same message = double tap. (Same data on another message is a new action,
    // e.g. "⏭ O‘tkazib yuborish" on two consecutive prompts.)
    const messageId = query.message?.message_id ?? query.inline_message_id ?? '';
    const key = `${ctx.from.id}:${messageId}:${data}`;
    const now = Date.now();
    const last = recent.get(key);
    if (last !== undefined && now - last < DEDUP_MS) {
      await ctx.answerCbQuery().catch(() => undefined);
      return;
    }
    recent.set(key, now);
    if (recent.size > 5000) {
      for (const [k, t] of recent) if (now - t > DEDUP_MS) recent.delete(k);
    }

    let answered = false;
    const original = ctx.answerCbQuery.bind(ctx);
    ctx.answerCbQuery = ((...args: Parameters<typeof original>) => {
      answered = true;
      return original(...args);
    }) as typeof ctx.answerCbQuery;

    await rateLimit.userLock.run(`cb:${ctx.from.id}`, async () => {
      await next();
    });
    if (!answered) await original().catch(() => undefined);
  };
}

/**
 * Registers/refreshes the Telegram user and exposes it as ctx.auth.user / actor / isAdmin.
 * Profiles are cached briefly to avoid a DB write on every update.
 */
export function authMiddleware(users: UsersService, adminPolicy: AdminPolicy): MiddlewareFn<BotContext> {
  const cache = new Map<number, { user: User; fingerprint: string; at: number }>();
  const TTL_MS = 5 * 60_000;
  return async (ctx, next) => {
    const from = ctx.from;
    if (!from) return;
    const fingerprint = [from.username, from.first_name, from.last_name, from.language_code].join('|');
    const cached = cache.get(from.id);
    let user: User;
    if (cached && cached.fingerprint === fingerprint && Date.now() - cached.at < TTL_MS) {
      user = cached.user;
    } else {
      user = await users.registerOrUpdate(from);
      cache.set(from.id, { user, fingerprint, at: Date.now() });
      if (cache.size > 10_000) cache.clear();
    }
    ctx.auth = { user, actor: users.toActor(user), isAdmin: adminPolicy.isAdmin(user.telegramId) };
    await next();
  };
}

/** Wrap an admin handler: non-admins are refused before any work happens. */
export function adminOnly(handler: (ctx: BotContext) => Promise<unknown>): (ctx: BotContext) => Promise<void> {
  return async (ctx) => {
    if (!ctx.auth.isAdmin) {
      if (ctx.callbackQuery) await ctx.answerCbQuery(T.forbidden, { show_alert: true }).catch(() => undefined);
      else await ctx.reply(T.forbidden);
      return;
    }
    await handler(ctx);
  };
}

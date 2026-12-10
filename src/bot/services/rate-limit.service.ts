import { Injectable } from '@nestjs/common';
import { DomainError } from '../../common/errors/domain-error';
import { KeyedMutex, RateLimiter } from '../../common/utils/rate-limiter';

export type LimitedAction = 'update' | 'checkout' | 'addToCart' | 'search' | 'adminWrite';

/** Per-user limits for sensitive actions (counts per window). */
const LIMITS: Record<LimitedAction, { limit: number; windowMs: number }> = {
  update: { limit: 30, windowMs: 10_000 }, // any update: flood protection
  checkout: { limit: 3, windowMs: 60_000 },
  addToCart: { limit: 30, windowMs: 60_000 },
  search: { limit: 15, windowMs: 60_000 },
  adminWrite: { limit: 60, windowMs: 60_000 },
};

@Injectable()
export class RateLimitService {
  private readonly limiters = new Map<LimitedAction, RateLimiter>(
    (Object.keys(LIMITS) as LimitedAction[]).map((k) => [k, new RateLimiter(LIMITS[k].limit, LIMITS[k].windowMs)]),
  );
  /** Serialises sensitive operations per user (e.g. checkout confirmation). */
  readonly userLock = new KeyedMutex();

  allow(action: LimitedAction, telegramId: number | bigint): boolean {
    return this.limiters.get(action)!.consume(String(telegramId));
  }

  /** Throws DomainError('RATE_LIMITED') when exceeded. */
  consume(action: LimitedAction, telegramId: number | bigint): void {
    if (!this.allow(action, telegramId)) throw new DomainError('RATE_LIMITED');
  }
}

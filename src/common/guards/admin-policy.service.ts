import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { DomainError } from '../errors/domain-error';

/** The authenticated Telegram user performing an action. */
export interface Actor {
  userId: string;
  telegramId: bigint;
}

/**
 * Single source of truth for admin authorization.
 * Admins are identified ONLY by numeric Telegram IDs from ADMIN_TELEGRAM_IDS —
 * never by username or by the role column (which is informational).
 * Admin business services call assertAdmin() themselves, so authorization does not
 * depend on the Telegram UI layer.
 */
@Injectable()
export class AdminPolicy {
  constructor(private readonly config: AppConfigService) {}

  isAdmin(telegramId: bigint | number | undefined | null): boolean {
    if (telegramId === undefined || telegramId === null) return false;
    return this.config.adminTelegramIds.has(BigInt(telegramId));
  }

  assertAdmin(actor: Actor | undefined | null): asserts actor is Actor {
    if (!actor || !this.isAdmin(actor.telegramId)) {
      throw new DomainError('FORBIDDEN');
    }
  }
}

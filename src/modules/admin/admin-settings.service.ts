import { Injectable } from '@nestjs/common';
import { Actor, AdminPolicy } from '../../common/guards/admin-policy.service';
import { AppConfigService } from '../../config/app-config.service';

export interface SettingsSnapshot {
  shopName: string;
  currency: string;
  currencyDecimals: number;
  adminCount: number;
  botMode: string;
  environment: string;
  contactPhone?: string;
  contactUsername?: string;
  contactHours?: string;
  pageSize: number;
  maxCartItemQuantity: number;
}

/**
 * Read-only view of runtime settings for admins. Settings are environment variables
 * by design (12-factor); secrets (token, DB URL, webhook secret) are never exposed.
 */
@Injectable()
export class AdminSettingsService {
  constructor(
    private readonly config: AppConfigService,
    private readonly adminPolicy: AdminPolicy,
  ) {}

  snapshot(actor: Actor): SettingsSnapshot {
    this.adminPolicy.assertAdmin(actor);
    const shop = this.config.shop;
    return {
      shopName: shop.name,
      currency: this.config.currency.code,
      currencyDecimals: this.config.currency.decimals,
      adminCount: this.config.adminTelegramIds.size,
      botMode: this.config.botMode,
      environment: this.config.nodeEnv,
      contactPhone: shop.phone,
      contactUsername: shop.username,
      contactHours: shop.hours,
      pageSize: this.config.pageSize,
      maxCartItemQuantity: this.config.maxCartItemQuantity,
    };
  }
}

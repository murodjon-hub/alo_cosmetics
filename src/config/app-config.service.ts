import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from './env.validation';

export interface CurrencyConfig {
  code: string;
  decimals: number;
}

export interface ShopContactConfig {
  name: string;
  phone?: string;
  username?: string;
  hours?: string;
}

/** Typed, read-only access to configuration. Everything comes from environment variables. */
@Injectable()
export class AppConfigService {
  private readonly adminIds: ReadonlySet<bigint>;

  constructor(private readonly config: ConfigService<EnvironmentVariables, true>) {
    this.adminIds = parseAdminIds(this.config.get('ADMIN_TELEGRAM_IDS', { infer: true }));
  }

  get nodeEnv(): string {
    return this.config.get('NODE_ENV', { infer: true });
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }

  get port(): number {
    return this.config.get('PORT', { infer: true });
  }

  get botToken(): string {
    return this.config.get('BOT_TOKEN', { infer: true });
  }

  get botMode(): 'polling' | 'webhook' {
    return this.config.get('BOT_MODE', { infer: true });
  }

  get webhook(): { domain: string; path: string; secret: string } {
    return {
      domain: this.config.get('WEBHOOK_DOMAIN', { infer: true }) ?? '',
      path: this.config.get('WEBHOOK_PATH', { infer: true }),
      secret: this.config.get('WEBHOOK_SECRET', { infer: true }) ?? '',
    };
  }

  get adminTelegramIds(): ReadonlySet<bigint> {
    return this.adminIds;
  }

  get currency(): CurrencyConfig {
    return {
      code: this.config.get('CURRENCY', { infer: true }),
      decimals: this.config.get('CURRENCY_DECIMALS', { infer: true }),
    };
  }

  get shop(): ShopContactConfig {
    return {
      name: this.config.get('SHOP_NAME', { infer: true }),
      phone: this.config.get('SHOP_CONTACT_PHONE', { infer: true }),
      username: this.config.get('SHOP_CONTACT_USERNAME', { infer: true })?.replace(/^@/, ''),
      hours: this.config.get('SHOP_CONTACT_HOURS', { infer: true }),
    };
  }

  /** Mini App URL (https) or undefined when the Mini App is not configured. */
  get webAppUrl(): string | undefined {
    return this.config.get('WEBAPP_URL', { infer: true }) || undefined;
  }

  /** Browser-preview user for the Mini App; never active in production. */
  get webAppDevUserId(): bigint | undefined {
    if (this.isProduction) return undefined;
    const raw = this.config.get('WEBAPP_DEV_USER_ID', { infer: true });
    return raw ? BigInt(raw) : undefined;
  }

  get timezone(): string {
    return this.config.get('TIMEZONE', { infer: true });
  }

  get pageSize(): number {
    return this.config.get('PAGE_SIZE', { infer: true });
  }

  get maxCartItemQuantity(): number {
    return this.config.get('MAX_CART_ITEM_QUANTITY', { infer: true });
  }
}

export function parseAdminIds(raw: string | undefined): ReadonlySet<bigint> {
  const ids = new Set<bigint>();
  for (const part of (raw ?? '').split(',')) {
    const trimmed = part.trim();
    if (/^\d+$/.test(trimmed)) ids.add(BigInt(trimmed));
  }
  return ids;
}

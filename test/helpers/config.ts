import { ConfigService } from '@nestjs/config';
import { AppConfigService } from '../../src/config/app-config.service';

export const ADMIN_TG_ID = 900000001n;
export const CUSTOMER_TG_ID = 100000001n;

/** AppConfigService backed by an in-memory map (no .env needed). */
export function makeConfig(overrides: Record<string, unknown> = {}): AppConfigService {
  const values: Record<string, unknown> = {
    NODE_ENV: 'test',
    PORT: 3000,
    LOG_LEVEL: 'silent',
    BOT_TOKEN: '123456:test-token',
    ADMIN_TELEGRAM_IDS: `${ADMIN_TG_ID}, 900000002`,
    BOT_MODE: 'polling',
    WEBHOOK_PATH: '/telegram/webhook',
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://unused',
    CURRENCY: 'KRW',
    CURRENCY_DECIMALS: 0,
    SHOP_NAME: 'Test Shop',
    TIMEZONE: 'Asia/Seoul',
    PAGE_SIZE: 6,
    MAX_CART_ITEM_QUANTITY: 20,
    ...overrides,
  };
  const fake = { get: (key: string) => values[key] } as unknown as ConfigService;
  return new AppConfigService(fake as never);
}

import { plainToInstance, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateIf,
  validateSync,
} from 'class-validator';

export class EnvironmentVariables {
  @IsIn(['development', 'production', 'test'])
  NODE_ENV: 'development' | 'production' | 'test' = 'development';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  @IsIn(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
  LOG_LEVEL = 'info';

  @IsString()
  @Matches(/^\d+:[\w-]+$/, { message: 'BOT_TOKEN has an invalid format' })
  BOT_TOKEN: string;

  @IsString()
  @Matches(/^\s*\d+(\s*,\s*\d+)*\s*$/, {
    message: 'ADMIN_TELEGRAM_IDS must be a comma-separated list of numeric Telegram user IDs',
  })
  ADMIN_TELEGRAM_IDS: string;

  @IsIn(['polling', 'webhook'])
  BOT_MODE: 'polling' | 'webhook' = 'polling';

  @ValidateIf((o: EnvironmentVariables) => o.BOT_MODE === 'webhook')
  @Matches(/^https:\/\/[^\s/]+$/, { message: 'WEBHOOK_DOMAIN must be an https:// origin without a trailing path' })
  WEBHOOK_DOMAIN?: string;

  @ValidateIf((o: EnvironmentVariables) => o.BOT_MODE === 'webhook')
  @Matches(/^\/[\w\-/]+$/, { message: 'WEBHOOK_PATH must start with /' })
  WEBHOOK_PATH = '/telegram/webhook';

  @ValidateIf((o: EnvironmentVariables) => o.BOT_MODE === 'webhook')
  @Matches(/^[A-Za-z0-9_-]{16,256}$/, {
    message: 'WEBHOOK_SECRET must be 16-256 characters of A-Z, a-z, 0-9, _ or -',
  })
  WEBHOOK_SECRET?: string;

  /** Public HTTPS URL of the Mini App (e.g. https://bot.example.com/app/). Optional. */
  @IsOptional()
  @Matches(/^https:\/\/[^\s]+$/, { message: 'WEBAPP_URL must be an https:// URL (Telegram requires HTTPS)' })
  WEBAPP_URL?: string;

  /**
   * Development only: Telegram user ID used when the Mini App is opened in a normal browser
   * (no Telegram signature). Ignored when NODE_ENV=production.
   */
  @IsOptional()
  @Matches(/^\d+$/)
  WEBAPP_DEV_USER_ID?: string;

  @IsString()
  @IsNotEmpty()
  DATABASE_URL: string;

  @Matches(/^[A-Z]{3}$/, { message: 'CURRENCY must be an ISO 4217 code such as KRW' })
  CURRENCY = 'UZS';

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3)
  CURRENCY_DECIMALS: number = 0;

  @IsString()
  SHOP_NAME = 'Alo Cosmetics';

  /** IANA timezone used to display dates to users and admins. */
  @Matches(/^[A-Za-z_]+(\/[A-Za-z_+-]+)*$/)
  TIMEZONE = 'Asia/Tashkent';

  @IsOptional()
  @IsString()
  SHOP_CONTACT_PHONE?: string;

  @IsOptional()
  @Matches(/^@?[A-Za-z0-9_]{4,32}$/)
  SHOP_CONTACT_USERNAME?: string;

  @IsOptional()
  @IsString()
  SHOP_CONTACT_HOURS?: string;

  @Type(() => Number)
  @IsInt()
  @Min(3)
  @Max(20)
  PAGE_SIZE: number = 6;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  MAX_CART_ITEM_QUANTITY: number = 20;
}

/** Used by ConfigModule.forRoot({ validate }). Throws on invalid configuration (fail fast). */
export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    // Treat empty strings as "not set" so defaults apply.
    if (value !== '') cleaned[key] = value;
  }
  const validated = plainToInstance(EnvironmentVariables, cleaned, {
    enableImplicitConversion: true,
    exposeDefaultValues: true,
  });
  const errors = validateSync(validated, { skipMissingProperties: false, forbidUnknownValues: false });
  if (errors.length > 0) {
    // Only property names and constraint messages are reported — never the values (they may be secrets).
    const details = errors
      .map((e) => `${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`)
      .join('; ');
    throw new Error(`Invalid environment configuration — ${details}`);
  }
  return validated;
}

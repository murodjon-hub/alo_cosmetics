import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import type { RequestHandler } from 'express';
import { Telegraf } from 'telegraf';
import { safeErrorSerializer } from '../common/utils/log-redact';
import { AppConfigService } from '../config/app-config.service';
import { TELEGRAF_BOT } from './bot.constants';
import { BotContext } from './bot.types';
import { BotUpdate } from './bot.update';
import { setDisplayTimezone } from './views/order.view';

const ALLOWED_UPDATES = ['message', 'callback_query'] as const;
const SESSION_TTL_DAYS = 30;

/**
 * Bot lifecycle: registers the update pipeline, then starts long polling (development)
 * or registers a webhook protected by a secret token (production).
 */
@Injectable()
export class BotService implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(BotService.name);
  private polling = false;
  private sessionCleanup?: NodeJS.Timeout;
  private webhookRetry?: NodeJS.Timeout;

  constructor(
    @Inject(TELEGRAF_BOT) private readonly bot: Telegraf<BotContext>,
    private readonly update: BotUpdate,
    private readonly config: AppConfigService,
  ) {}

  onModuleInit(): void {
    setDisplayTimezone(this.config.timezone);
    this.update.register();
    // Last-resort handler; the error-boundary middleware normally handles everything.
    this.bot.catch((err) => this.logger.error({ err: safeErrorSerializer(err) }, 'Unhandled Telegraf error'));
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.registerCommands();
    this.sessionCleanup = setInterval(() => void this.purgeSessions(), 24 * 60 * 60 * 1000);
    this.sessionCleanup.unref();

    if (this.config.botMode === 'webhook') {
      void this.registerWebhook();
      return;
    }

    // Long polling: launch() resolves only when the bot stops, so do not await it.
    this.polling = true;
    this.bot
      .launch({ allowedUpdates: [...ALLOWED_UPDATES], dropPendingUpdates: false }, () =>
        this.logger.log('Bot started (long polling)'),
      )
      .catch((err) => {
        this.polling = false;
        this.logger.error({ err: safeErrorSerializer(err) }, 'Long polling stopped with an error');
      });
  }

  onApplicationShutdown(signal?: string): void {
    if (this.sessionCleanup) clearInterval(this.sessionCleanup);
    if (this.webhookRetry) clearTimeout(this.webhookRetry);
    if (this.polling) {
      this.bot.stop(signal ?? 'shutdown');
      this.polling = false;
    }
  }

  /**
   * Express middleware for webhook mode. Telegraf verifies the
   * X-Telegram-Bot-Api-Secret-Token header and rejects other requests with 401.
   */
  webhookMiddleware(): RequestHandler {
    const { path, secret } = this.config.webhook;
    return this.bot.webhookCallback(path, { secretToken: secret }) as unknown as RequestHandler;
  }

  /** Registers the webhook; retries with backoff so a Telegram/network blip never blocks startup. */
  private async registerWebhook(attempt = 1): Promise<void> {
    const { domain, path, secret } = this.config.webhook;
    try {
      await this.bot.telegram.setWebhook(`${domain}${path}`, {
        secret_token: secret,
        allowed_updates: [...ALLOWED_UPDATES],
        drop_pending_updates: false,
        max_connections: 40,
      });
      this.logger.log(`Webhook registered on ${domain}${path}`);
    } catch (err) {
      const delayMs = Math.min(60_000, 2_000 * 2 ** Math.min(attempt, 5));
      this.logger.error({ err: safeErrorSerializer(err), attempt, retryInMs: delayMs }, 'Webhook registration failed');
      this.webhookRetry = setTimeout(() => void this.registerWebhook(attempt + 1), delayMs);
      this.webhookRetry.unref();
    }
  }

  private async registerCommands(): Promise<void> {
    try {
      await this.bot.telegram.setMyCommands([
        { command: 'start', description: 'Bosh menyu' },
        { command: 'cancel', description: 'Amalni bekor qilish' },
      ]);
      for (const adminId of this.config.adminTelegramIds) {
        await this.bot.telegram
          .setMyCommands(
            [
              { command: 'start', description: 'Bosh menyu' },
              { command: 'admin', description: 'Admin panel' },
              { command: 'cancel', description: 'Amalni bekor qilish' },
            ],
            { scope: { type: 'chat', chat_id: Number(adminId) } },
          )
          .catch(() => undefined); // admin has not started the bot yet
      }
    } catch (err) {
      this.logger.warn({ err: safeErrorSerializer(err) }, 'Could not register bot commands');
    }
    await this.registerMenuButton();
  }

  /** "Shop" button next to the message field opens the Mini App (when WEBAPP_URL is set). */
  private async registerMenuButton(): Promise<void> {
    const url = this.config.webAppUrl;
    try {
      await this.bot.telegram.setChatMenuButton({
        menuButton: url ? { type: 'web_app', text: 'Shop', web_app: { url } } : { type: 'commands' },
      });
      if (url) this.logger.log('Mini App menu button registered');
    } catch (err) {
      this.logger.warn({ err: safeErrorSerializer(err) }, 'Could not set the Mini App menu button');
    }
  }

  private async purgeSessions(): Promise<void> {
    try {
      const removed = await this.update.sessionStore.purgeOlderThan(SESSION_TTL_DAYS);
      if (removed > 0) this.logger.log({ removed }, 'Purged stale bot sessions');
    } catch (err) {
      this.logger.warn({ err: safeErrorSerializer(err) }, 'Session purge failed');
    }
  }
}

import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import * as express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { BotService } from './bot/bot.service';
import { AppConfigService } from './config/app-config.service';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();

  const config = app.get(AppConfigService);
  if (config.botMode === 'webhook') {
    // Mounted before listen(); Telegraf answers only on WEBHOOK_PATH and verifies the secret header.
    app.use(app.get(BotService).webhookMiddleware());
  }

  // Admin page photo upload: the image is the raw request body (JSON bodies are untouched).
  app.use('/api/admin', express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }));

  // Telegram Mini App UI (static files). API lives under /api.
  // src/main.ts (ts-node) → ../web ; dist/src/main.js (build) → ../../web
  const webDir =
    [join(__dirname, '..', 'web'), join(__dirname, '..', '..', 'web')].find((d) => existsSync(join(d, 'index.html'))) ??
    join(__dirname, '..', 'web');
  app.use(
    '/app',
    express.static(webDir, {
      index: 'index.html',
      // "no-cache" = the phone may keep a copy but must ask the server first (cheap 304 via ETag),
      // so a deploy shows up immediately inside Telegram instead of after an hour.
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  await app.listen(config.port, '0.0.0.0');
  app.get(Logger).log(`HTTP server listening on port ${config.port} (bot mode: ${config.botMode})`);
}

bootstrap().catch((err: unknown) => {
  // Configuration errors land here; the message never contains secret values.
  // eslint-disable-next-line no-console
  console.error('Fatal startup error:', err instanceof Error ? err.message : err);
  process.exit(1);
});

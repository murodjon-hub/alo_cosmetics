import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Telegraf } from 'telegraf';
import { TELEGRAF_BOT } from '../bot/bot.constants';
import { BotContext } from '../bot/bot.types';
import { safeErrorSerializer } from '../common/utils/log-redact';

interface CachedFile {
  body: Buffer;
  contentType: string;
}

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_CACHE_BYTES = 64 * 1024 * 1024;

/**
 * Serves product photos uploaded through Telegram (stored as file_id) to the Mini App.
 * The download URL contains the bot token, so it never leaves the server; files are cached
 * in memory (LRU by insertion, bounded size).
 */
@Injectable()
export class TelegramFileService {
  private readonly logger = new Logger(TelegramFileService.name);
  private readonly cache = new Map<string, CachedFile>();
  private cacheBytes = 0;
  private readonly inflight = new Map<string, Promise<CachedFile | null>>();

  constructor(@Inject(TELEGRAF_BOT) private readonly bot: Telegraf<BotContext>) {}

  async get(fileId: string): Promise<CachedFile | null> {
    const cached = this.cache.get(fileId);
    if (cached) {
      this.cache.delete(fileId); // refresh LRU position
      this.cache.set(fileId, cached);
      return cached;
    }
    const pending = this.inflight.get(fileId);
    if (pending) return pending;
    const task = this.download(fileId).finally(() => this.inflight.delete(fileId));
    this.inflight.set(fileId, task);
    return task;
  }

  private async download(fileId: string): Promise<CachedFile | null> {
    try {
      const link = await this.bot.telegram.getFileLink(fileId);
      const res = await fetch(link, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) return null;
      const body = Buffer.from(await res.arrayBuffer());
      if (body.length === 0 || body.length > MAX_FILE_BYTES) return null;
      const file = { body, contentType: sniffImageType(body) };
      this.remember(fileId, file);
      return file;
    } catch (err) {
      this.logger.warn({ err: safeErrorSerializer(err) }, 'Could not fetch product photo from Telegram');
      return null;
    }
  }

  private remember(fileId: string, file: CachedFile): void {
    this.cache.set(fileId, file);
    this.cacheBytes += file.body.length;
    for (const [key, value] of this.cache) {
      if (this.cacheBytes <= MAX_CACHE_BYTES) break;
      this.cache.delete(key);
      this.cacheBytes -= value.body.length;
    }
  }
}

function sniffImageType(b: Buffer): string {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return 'image/jpeg';
}

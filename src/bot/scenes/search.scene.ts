import { Injectable } from '@nestjs/common';
import { cleanText } from '../../common/utils/html';
import { BotContext } from '../bot.types';
import { CatalogHandler } from '../handlers/catalog.handler';
import { CB } from '../callbacks';
import { BTN, T } from '../i18n/uz';
import { btn, inline } from '../keyboards/common.keyboards';
import { RateLimitService } from '../services/rate-limit.service';
import { endFlow, Scene, startFlow } from './flow';

/** "🔎 Qidirish": asks for a query, then shows paginated results. */
@Injectable()
export class SearchScene implements Scene {
  readonly id = 'search' as const;
  readonly adminOnly = false;

  constructor(
    private readonly catalog: CatalogHandler,
    private readonly rateLimit: RateLimitService,
  ) {}

  async enter(ctx: BotContext): Promise<void> {
    startFlow(ctx, this.id, 'query');
    await ctx.reply(T.searchPrompt, { reply_markup: inline([[btn(BTN.cancel, CB.searchCancel)]]) });
  }

  async onText(ctx: BotContext, text: string): Promise<void> {
    const query = cleanText(text).slice(0, 64);
    if (query.length < 2) {
      await ctx.reply(T.searchTooShort);
      return;
    }
    this.rateLimit.consume('search', ctx.from!.id);
    endFlow(ctx);
    await this.catalog.showSearch(ctx, query, 0);
  }

  async onCancel(ctx: BotContext): Promise<void> {
    endFlow(ctx);
    if (ctx.callbackQuery) await ctx.deleteMessage().catch(() => undefined);
    else await ctx.reply(T.cancelled);
  }
}

import { Injectable } from '@nestjs/common';
import { cleanText, escapeHtml } from '../../../common/utils/html';
import { CategoriesService } from '../../../modules/categories/categories.service';
import { BotContext } from '../../bot.types';
import { RX } from '../../callbacks';
import { T } from '../../i18n/uz';
import { TA } from '../../i18n/uz-admin';
import { adminCategoriesKeyboard, adminCategoryKeyboard, flowCancelKeyboard } from '../../keyboards/admin.keyboards';
import { adminOnly } from '../../middleware/bot.middleware';
import { activeFlow, endFlow, Scene, startFlow } from '../../scenes/flow';
import { MenuService } from '../../services/menu.service';
import { RateLimitService } from '../../services/rate-limit.service';
import { clearInlineKeyboard, render, send } from '../../utils/render';
import { Bot, BotHandler, matchOf } from '../handler.types';

@Injectable()
export class AdminCategoriesHandler implements BotHandler {
  constructor(
    private readonly categories: CategoriesService,
    private readonly rateLimit: RateLimitService,
  ) {}

  register(bot: Bot): void {
    bot.action(RX.aCategories, adminOnly((ctx) => this.showList(ctx)));
    bot.action(RX.aCategory, adminOnly((ctx) => this.showCategory(ctx, matchOf(ctx)[1])));
    bot.action(RX.aCategoryToggle, adminOnly((ctx) => this.toggle(ctx, matchOf(ctx)[1])));
  }

  async showList(ctx: BotContext, mode: 'render' | 'send' = 'render'): Promise<void> {
    const list = await this.categories.listAll(ctx.auth.actor);
    const view = {
      text: list.length ? TA.categoriesTitle : `${TA.categoriesTitle}\n\n${TA.noCategories}`,
      keyboard: adminCategoriesKeyboard(list),
    };
    await (mode === 'render' ? render(ctx, view) : send(ctx, view));
  }

  async showCategory(ctx: BotContext, categoryId: string, mode: 'render' | 'send' = 'render'): Promise<void> {
    const c = await this.categories.get(ctx.auth.actor, categoryId);
    const view = { text: TA.categoryDetail(escapeHtml(c.name), c.productCount, c.isActive), keyboard: adminCategoryKeyboard(c) };
    await (mode === 'render' ? render(ctx, view) : send(ctx, view));
  }

  private async toggle(ctx: BotContext, categoryId: string): Promise<void> {
    this.rateLimit.consume('adminWrite', ctx.from!.id);
    const current = await this.categories.get(ctx.auth.actor, categoryId);
    const updated = await this.categories.setActive(ctx.auth.actor, categoryId, !current.isActive);
    await ctx.answerCbQuery(updated.isActive ? TA.activated : TA.deactivated);
    await this.showCategory(ctx, categoryId);
  }
}

@Injectable()
export class AdminCategoryCreateScene implements Scene, BotHandler {
  readonly id = 'adminCategoryCreate' as const;
  readonly adminOnly = true;

  constructor(
    private readonly categories: CategoriesService,
    private readonly handler: AdminCategoriesHandler,
    private readonly menu: MenuService,
    private readonly rateLimit: RateLimitService,
  ) {}

  register(bot: Bot): void {
    bot.action(
      RX.aCategoryNew,
      adminOnly(async (ctx) => {
        startFlow(ctx, this.id, 'name');
        await ctx.reply(TA.categoryNamePrompt, { reply_markup: flowCancelKeyboard() });
      }),
    );
  }

  async onText(ctx: BotContext, text: string): Promise<void> {
    if (!activeFlow(ctx, this.id)) return;
    const name = cleanText(text);
    if (name.length < 2 || name.length > 64) {
      await ctx.reply(TA.invalidText(2, 64), { reply_markup: flowCancelKeyboard() });
      return;
    }
    this.rateLimit.consume('adminWrite', ctx.from!.id);
    const category = await this.categories.create(ctx.auth.actor, name);
    endFlow(ctx);
    await ctx.reply(TA.categoryCreated);
    await this.handler.showCategory(ctx, category.id, 'send');
  }

  async onCancel(ctx: BotContext): Promise<void> {
    endFlow(ctx);
    await clearInlineKeyboard(ctx);
    await this.menu.adminMenu(ctx, T.cancelled);
  }
}

@Injectable()
export class AdminCategoryRenameScene implements Scene, BotHandler {
  readonly id = 'adminCategoryRename' as const;
  readonly adminOnly = true;

  constructor(
    private readonly categories: CategoriesService,
    private readonly handler: AdminCategoriesHandler,
    private readonly menu: MenuService,
    private readonly rateLimit: RateLimitService,
  ) {}

  register(bot: Bot): void {
    bot.action(
      RX.aCategoryRename,
      adminOnly(async (ctx) => {
        const categoryId = matchOf(ctx)[1];
        await this.categories.get(ctx.auth.actor, categoryId);
        startFlow(ctx, this.id, 'name', { categoryId });
        await ctx.reply(TA.categoryRenamePrompt, { reply_markup: flowCancelKeyboard() });
      }),
    );
  }

  async onText(ctx: BotContext, text: string): Promise<void> {
    const flow = activeFlow(ctx, this.id);
    if (!flow) return;
    const name = cleanText(text);
    if (name.length < 2 || name.length > 64) {
      await ctx.reply(TA.invalidText(2, 64), { reply_markup: flowCancelKeyboard() });
      return;
    }
    this.rateLimit.consume('adminWrite', ctx.from!.id);
    const categoryId = flow.data.categoryId as string;
    await this.categories.rename(ctx.auth.actor, categoryId, name);
    endFlow(ctx);
    await ctx.reply(TA.saved);
    await this.handler.showCategory(ctx, categoryId, 'send');
  }

  async onCancel(ctx: BotContext): Promise<void> {
    endFlow(ctx);
    await clearInlineKeyboard(ctx);
    await this.menu.adminMenu(ctx, T.cancelled);
  }
}

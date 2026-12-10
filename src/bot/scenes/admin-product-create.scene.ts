import { Injectable } from '@nestjs/common';
import { escapeHtml, escapeHtmlFit, cleanText } from '../../common/utils/html';
import { formatMoney, parseMoney } from '../../common/utils/money';
import { AppConfigService } from '../../config/app-config.service';
import { CategoriesService } from '../../modules/categories/categories.service';
import { parseVariantLines, VariantInputDto } from '../../modules/products/products.dto';
import { ProductsService } from '../../modules/products/products.service';
import { BotContext } from '../bot.types';
import { T } from '../i18n/uz';
import { TA } from '../i18n/uz-admin';
import { categoryPickerKeyboard, flowCancelKeyboard, flowSaveKeyboard, flowSkipKeyboard } from '../keyboards/admin.keyboards';
import { AdminProductPresenter } from '../services/admin-product.presenter';
import { MenuService } from '../services/menu.service';
import { clearInlineKeyboard, send } from '../utils/render';
import { activeFlow, endFlow, Scene, setStep, startFlow } from './flow';

type Step = 'name' | 'brand' | 'category' | 'description' | 'photo' | 'variants' | 'confirm';

interface Draft {
  name?: string;
  brand?: string;
  categoryId?: string;
  categoryName?: string;
  description?: string;
  photoFileId?: string;
  variants?: VariantInputDto[];
}

/** "➕ Yangi mahsulot": name → brand → category → description → photo → sizes → preview → save. */
@Injectable()
export class AdminProductCreateScene implements Scene {
  readonly id = 'adminProductCreate' as const;
  readonly adminOnly = true;

  constructor(
    private readonly products: ProductsService,
    private readonly categories: CategoriesService,
    private readonly config: AppConfigService,
    private readonly presenter: AdminProductPresenter,
    private readonly menu: MenuService,
  ) {}

  async enter(ctx: BotContext): Promise<void> {
    const active = (await this.categories.listAll(ctx.auth.actor)).filter((c) => c.isActive);
    if (active.length === 0) {
      await ctx.reply(TA.newCategoryNone);
      return;
    }
    startFlow(ctx, this.id, 'name');
    await ctx.reply(TA.newName, { parse_mode: 'HTML', reply_markup: flowCancelKeyboard() });
  }

  async onText(ctx: BotContext, text: string): Promise<void> {
    const flow = ctx.session.flow!;
    const step = flow.step as Step;
    const value = cleanText(text);
    switch (step) {
      case 'name':
        if (value.length < 2 || value.length > 128) return this.retry(ctx, TA.invalidText(2, 128));
        setStep(ctx, 'brand', { name: value });
        await ctx.reply(TA.newBrand, { parse_mode: 'HTML', reply_markup: flowCancelKeyboard() });
        return;
      case 'brand': {
        if (value.length < 1 || value.length > 64) return this.retry(ctx, TA.invalidText(1, 64));
        setStep(ctx, 'category', { brand: value });
        await this.askCategory(ctx);
        return;
      }
      case 'category':
        await this.askCategory(ctx);
        return;
      case 'description': {
        const description = text.trim();
        if (description.length > 2000) return this.retry(ctx, TA.invalidText(0, 2000));
        setStep(ctx, 'photo', { description });
        await ctx.reply(TA.newPhoto, { reply_markup: flowSkipKeyboard() });
        return;
      }
      case 'photo':
        await ctx.reply(TA.sendPhoto, { reply_markup: flowSkipKeyboard() });
        return;
      case 'variants': {
        const variants = parseVariantLines(text, (raw) => parseMoney(raw, this.config.currency));
        if (!variants) return this.retry(ctx, TA.invalidVariants);
        setStep(ctx, 'confirm', { variants });
        await this.showPreview(ctx);
        return;
      }
      case 'confirm':
        await ctx.reply(TA.previewTitle, { parse_mode: 'HTML', reply_markup: flowSaveKeyboard() });
        return;
    }
  }

  async onPhoto(ctx: BotContext, fileId: string): Promise<void> {
    if (!activeFlow(ctx, this.id, 'photo')) {
      await ctx.reply(T.unknownCommand);
      return;
    }
    setStep(ctx, 'variants', { photoFileId: fileId });
    await this.askVariants(ctx);
  }

  async pickCategory(ctx: BotContext, categoryId: string): Promise<boolean> {
    if (!activeFlow(ctx, this.id, 'category')) return false;
    const category = await this.categories.get(ctx.auth.actor, categoryId);
    setStep(ctx, 'description', { categoryId: category.id, categoryName: category.name });
    await clearInlineKeyboard(ctx);
    await ctx.reply(TA.newDescription, { reply_markup: flowSkipKeyboard() });
    return true;
  }

  async skip(ctx: BotContext): Promise<boolean> {
    if (activeFlow(ctx, this.id, 'description')) {
      setStep(ctx, 'photo', { description: '' });
      await clearInlineKeyboard(ctx);
      await ctx.reply(TA.newPhoto, { reply_markup: flowSkipKeyboard() });
      return true;
    }
    if (activeFlow(ctx, this.id, 'photo')) {
      await clearInlineKeyboard(ctx);
      setStep(ctx, 'variants');
      await this.askVariants(ctx);
      return true;
    }
    return false;
  }

  async save(ctx: BotContext): Promise<boolean> {
    const flow = activeFlow(ctx, this.id, 'confirm');
    if (!flow) return false;
    const d = flow.data as Draft;
    const product = await this.products.create(ctx.auth.actor, {
      categoryId: d.categoryId!,
      name: d.name!,
      brand: d.brand!,
      description: d.description ?? '',
      photoFileId: d.photoFileId,
      variants: d.variants!,
    });
    endFlow(ctx);
    await clearInlineKeyboard(ctx);
    await ctx.reply(TA.productCreated);
    await this.presenter.showProduct(ctx, product.id, 'send');
    return true;
  }

  async onCancel(ctx: BotContext): Promise<void> {
    endFlow(ctx);
    await clearInlineKeyboard(ctx);
    await this.menu.adminMenu(ctx, T.cancelled);
  }

  private async askCategory(ctx: BotContext): Promise<void> {
    const active = (await this.categories.listAll(ctx.auth.actor)).filter((c) => c.isActive);
    await ctx.reply(TA.newCategory, { reply_markup: categoryPickerKeyboard(active) });
  }

  private async askVariants(ctx: BotContext): Promise<void> {
    await ctx.reply(TA.newVariants(this.config.currency.code), { parse_mode: 'HTML', reply_markup: flowCancelKeyboard() });
  }

  private async retry(ctx: BotContext, message: string): Promise<void> {
    await ctx.reply(message, { parse_mode: 'HTML', reply_markup: flowCancelKeyboard() });
  }

  private async showPreview(ctx: BotContext): Promise<void> {
    const d = ctx.session.flow!.data as Draft;
    const currency = this.config.currency;
    const text = [
      TA.previewTitle,
      '',
      `<b>${escapeHtml(d.brand)}</b> — <b>${escapeHtml(d.name)}</b>`,
      `📂 ${escapeHtml(d.categoryName)}`,
      '',
      d.description ? escapeHtmlFit(d.description, 500) : '—',
      '',
      T.sizes,
      ...(d.variants ?? []).map((v) => `• ${v.sizeMl} ml — ${formatMoney(v.price, currency)} · zaxira: ${v.stock}`),
    ].join('\n');
    await send(ctx, { text, keyboard: flowSaveKeyboard(), photo: d.photoFileId });
  }
}

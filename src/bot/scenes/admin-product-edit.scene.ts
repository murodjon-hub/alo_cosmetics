import { Injectable } from '@nestjs/common';
import { cleanText } from '../../common/utils/html';
import { parseMoney } from '../../common/utils/money';
import { AppConfigService } from '../../config/app-config.service';
import { CategoriesService } from '../../modules/categories/categories.service';
import { parseVariantLines } from '../../modules/products/products.dto';
import { ProductsService } from '../../modules/products/products.service';
import { BotContext } from '../bot.types';
import { T } from '../i18n/uz';
import { TA } from '../i18n/uz-admin';
import { categoryPickerKeyboard, flowCancelKeyboard } from '../keyboards/admin.keyboards';
import { AdminProductPresenter } from '../services/admin-product.presenter';
import { MenuService } from '../services/menu.service';
import { RateLimitService } from '../services/rate-limit.service';
import { clearInlineKeyboard } from '../utils/render';
import { activeFlow, endFlow, Scene, startFlow } from './flow';

export type EditField = 'name' | 'brand' | 'description' | 'photo' | 'category' | 'price' | 'stock' | 'variant';

interface EditData {
  productId: string;
  field: EditField;
  variantId?: string;
}

/** Single-value edits of a product or one of its sizes. */
@Injectable()
export class AdminProductEditScene implements Scene {
  readonly id = 'adminProductEdit' as const;
  readonly adminOnly = true;

  constructor(
    private readonly products: ProductsService,
    private readonly categories: CategoriesService,
    private readonly config: AppConfigService,
    private readonly presenter: AdminProductPresenter,
    private readonly menu: MenuService,
    private readonly rateLimit: RateLimitService,
  ) {}

  async enterProductField(ctx: BotContext, productId: string, field: EditField): Promise<void> {
    await this.products.adminGet(ctx.auth.actor, productId); // existence + authorization
    startFlow(ctx, this.id, 'input', { productId, field } satisfies EditData);
    const currency = this.config.currency.code;
    const prompts: Partial<Record<EditField, string>> = {
      name: TA.editName,
      brand: TA.editBrand,
      description: TA.editDescription,
      photo: TA.editPhoto,
      variant: TA.addVariant(currency),
    };
    if (field === 'category') {
      const active = (await this.categories.listAll(ctx.auth.actor)).filter((c) => c.isActive);
      await ctx.reply(TA.editCategory, { reply_markup: categoryPickerKeyboard(active) });
      return;
    }
    await ctx.reply(prompts[field] ?? TA.editName, { parse_mode: 'HTML', reply_markup: flowCancelKeyboard() });
  }

  async enterVariantField(ctx: BotContext, variantId: string, field: 'price' | 'stock'): Promise<void> {
    const variant = await this.products.getVariant(ctx.auth.actor, variantId);
    startFlow(ctx, this.id, 'input', { productId: variant.productId, variantId, field } satisfies EditData);
    const prompt =
      field === 'price' ? TA.editPrice(variant.sizeMl, this.config.currency.code) : TA.editStock(variant.sizeMl);
    await ctx.reply(prompt, { reply_markup: flowCancelKeyboard() });
  }

  async onText(ctx: BotContext, text: string): Promise<void> {
    const data = ctx.session.flow!.data as unknown as EditData;
    const actor = ctx.auth.actor;
    const value = cleanText(text);
    this.rateLimit.consume('adminWrite', ctx.from!.id);
    switch (data.field) {
      case 'name':
        if (value.length < 2 || value.length > 128) return this.retry(ctx, TA.invalidText(2, 128));
        await this.products.update(actor, data.productId, { name: value });
        break;
      case 'brand':
        if (value.length < 1 || value.length > 64) return this.retry(ctx, TA.invalidText(1, 64));
        await this.products.update(actor, data.productId, { brand: value });
        break;
      case 'description':
        if (text.trim().length > 2000) return this.retry(ctx, TA.invalidText(0, 2000));
        await this.products.update(actor, data.productId, { description: text.trim() });
        break;
      case 'price': {
        const price = parseMoney(value, this.config.currency);
        if (price === null) return this.retry(ctx, TA.invalidPrice);
        await this.products.updateVariant(actor, data.variantId!, { price });
        break;
      }
      case 'stock': {
        if (!/^\d{1,7}$/.test(value) || Number(value) > 1_000_000) return this.retry(ctx, TA.invalidStock);
        await this.products.updateVariant(actor, data.variantId!, { stock: Number(value) });
        break;
      }
      case 'variant': {
        const parsed = parseVariantLines(text, (raw) => parseMoney(raw, this.config.currency));
        if (!parsed || parsed.length !== 1) return this.retry(ctx, TA.invalidVariants);
        await this.products.addVariant(actor, data.productId, parsed[0]);
        break;
      }
      case 'photo':
        return this.retry(ctx, TA.sendPhoto);
      case 'category':
        await ctx.reply(TA.editCategory);
        return;
    }
    await this.finish(ctx, data.productId);
  }

  async onPhoto(ctx: BotContext, fileId: string): Promise<void> {
    const flow = activeFlow(ctx, this.id);
    const data = flow?.data as unknown as EditData | undefined;
    if (!data || data.field !== 'photo') {
      await ctx.reply(T.unknownCommand);
      return;
    }
    await this.products.update(ctx.auth.actor, data.productId, { photoFileId: fileId });
    await this.finish(ctx, data.productId);
  }

  async pickCategory(ctx: BotContext, categoryId: string): Promise<boolean> {
    const flow = activeFlow(ctx, this.id);
    const data = flow?.data as unknown as EditData | undefined;
    if (!data || data.field !== 'category') return false;
    await this.products.update(ctx.auth.actor, data.productId, { categoryId });
    await clearInlineKeyboard(ctx);
    await this.finish(ctx, data.productId);
    return true;
  }

  async onCancel(ctx: BotContext): Promise<void> {
    endFlow(ctx);
    await clearInlineKeyboard(ctx);
    await this.menu.adminMenu(ctx, T.cancelled);
  }

  private async finish(ctx: BotContext, productId: string): Promise<void> {
    endFlow(ctx);
    await ctx.reply(TA.saved);
    await this.presenter.showProduct(ctx, productId, 'send');
  }

  private async retry(ctx: BotContext, message: string): Promise<void> {
    await ctx.reply(message, { parse_mode: 'HTML', reply_markup: flowCancelKeyboard() });
  }
}

import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { ProductsService } from '../../modules/products/products.service';
import { BotContext } from '../bot.types';
import { adminProductKeyboard, adminVariantKeyboard } from '../keyboards/admin.keyboards';
import { render, send } from '../utils/render';
import { adminProductCard } from '../views/product.view';
import { TA } from '../i18n/uz-admin';
import { formatMoney } from '../../common/utils/money';
import { escapeHtml } from '../../common/utils/html';

/** Shared rendering of admin product screens (used by the handler and the product scenes). */
@Injectable()
export class AdminProductPresenter {
  constructor(
    private readonly products: ProductsService,
    private readonly config: AppConfigService,
  ) {}

  /** mode "render" edits the current message when possible; "send" always posts a new one. */
  async showProduct(ctx: BotContext, productId: string, mode: 'render' | 'send' = 'render'): Promise<void> {
    const product = await this.products.adminGet(ctx.auth.actor, productId);
    const view = {
      text: adminProductCard(product, this.config.currency),
      keyboard: adminProductKeyboard(product, this.config.currency),
      photo: product.photoFileId,
    };
    await (mode === 'render' ? render(ctx, view) : send(ctx, view));
  }

  async showVariant(ctx: BotContext, variantId: string): Promise<void> {
    const v = await this.products.getVariant(ctx.auth.actor, variantId);
    const text = [
      `<b>${escapeHtml(v.product.brand)} — ${escapeHtml(v.product.name)}</b>`,
      TA.variantMenu(v.sizeMl),
      '',
      `💰 ${formatMoney(v.price, this.config.currency)}`,
      `📦 Zaxira: <b>${v.stock}</b>`,
      v.isActive ? TA.active : TA.inactive,
    ].join('\n');
    await render(ctx, { text, keyboard: adminVariantKeyboard(v.id, v.productId, v.isActive) });
  }
}

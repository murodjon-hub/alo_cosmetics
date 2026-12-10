import { Injectable } from '@nestjs/common';
import { escapeHtml } from '../../../common/utils/html';
import { AppConfigService } from '../../../config/app-config.service';
import { CategoriesService } from '../../../modules/categories/categories.service';
import { ProductsService } from '../../../modules/products/products.service';
import { BotContext } from '../../bot.types';
import { RX } from '../../callbacks';
import { T } from '../../i18n/uz';
import { TA } from '../../i18n/uz-admin';
import { adminProductsKeyboard, confirmDeleteKeyboard } from '../../keyboards/admin.keyboards';
import { adminOnly } from '../../middleware/bot.middleware';
import { AdminProductCreateScene } from '../../scenes/admin-product-create.scene';
import { AdminProductEditScene, EditField } from '../../scenes/admin-product-edit.scene';
import { AdminProductPresenter } from '../../services/admin-product.presenter';
import { RateLimitService } from '../../services/rate-limit.service';
import { render } from '../../utils/render';
import { Bot, BotHandler, matchOf } from '../handler.types';

const FIELD_BY_CODE: Record<string, EditField> = {
  n: 'name',
  b: 'brand',
  d: 'description',
  f: 'photo',
  c: 'category',
};

@Injectable()
export class AdminProductsHandler implements BotHandler {
  constructor(
    private readonly products: ProductsService,
    private readonly categories: CategoriesService,
    private readonly config: AppConfigService,
    private readonly presenter: AdminProductPresenter,
    private readonly createScene: AdminProductCreateScene,
    private readonly editScene: AdminProductEditScene,
    private readonly rateLimit: RateLimitService,
  ) {}

  register(bot: Bot): void {
    bot.action(RX.aProducts, adminOnly((ctx) => this.showList(ctx, Number(matchOf(ctx)[1]))));
    bot.action(
      RX.aProductsByCategory,
      adminOnly((ctx) => {
        const m = matchOf(ctx);
        return this.showList(ctx, Number(m[2]), m[1]);
      }),
    );
    bot.action(
      RX.aProductsBack,
      adminOnly((ctx) => {
        const nav = ctx.session.adminProductsNav;
        return this.showList(ctx, nav?.page ?? 0, nav?.categoryId);
      }),
    );
    bot.action(RX.aProduct, adminOnly((ctx) => this.presenter.showProduct(ctx, matchOf(ctx)[1])));
    bot.action(RX.aProductNew, adminOnly((ctx) => this.createScene.enter(ctx)));
    bot.action(
      RX.aProductEdit,
      adminOnly((ctx) => {
        const m = matchOf(ctx);
        return this.editScene.enterProductField(ctx, m[2], FIELD_BY_CODE[m[1]]);
      }),
    );
    bot.action(RX.aProductToggle, adminOnly((ctx) => this.toggleProduct(ctx, matchOf(ctx)[1])));
    bot.action(RX.aProductDelete, adminOnly((ctx) => this.confirmDelete(ctx, matchOf(ctx)[1])));
    bot.action(RX.aProductDeleteYes, adminOnly((ctx) => this.deleteProduct(ctx, matchOf(ctx)[1])));

    bot.action(RX.aVariantAdd, adminOnly((ctx) => this.editScene.enterProductField(ctx, matchOf(ctx)[1], 'variant')));
    bot.action(RX.aVariant, adminOnly((ctx) => this.presenter.showVariant(ctx, matchOf(ctx)[1])));
    bot.action(RX.aVariantPrice, adminOnly((ctx) => this.editScene.enterVariantField(ctx, matchOf(ctx)[1], 'price')));
    bot.action(RX.aVariantStock, adminOnly((ctx) => this.editScene.enterVariantField(ctx, matchOf(ctx)[1], 'stock')));
    bot.action(RX.aVariantToggle, adminOnly((ctx) => this.toggleVariant(ctx, matchOf(ctx)[1])));
    bot.action(RX.aVariantDelete, adminOnly((ctx) => this.deleteVariant(ctx, matchOf(ctx)[1])));

    // Inline buttons used inside the product dialogues
    bot.action(
      RX.aFlowPickCategory,
      adminOnly(async (ctx) => {
        const id = matchOf(ctx)[1];
        const handled = (await this.createScene.pickCategory(ctx, id)) || (await this.editScene.pickCategory(ctx, id));
        if (!handled) await ctx.answerCbQuery(T.expiredButton);
      }),
    );
    bot.action(
      RX.aFlowSkip,
      adminOnly(async (ctx) => {
        if (!(await this.createScene.skip(ctx))) await ctx.answerCbQuery(T.expiredButton);
      }),
    );
    bot.action(
      RX.aFlowSave,
      adminOnly(async (ctx) => {
        this.rateLimit.consume('adminWrite', ctx.from!.id);
        if (!(await this.createScene.save(ctx))) await ctx.answerCbQuery(T.expiredButton);
      }),
    );
  }

  async showList(ctx: BotContext, page: number, categoryId?: string): Promise<void> {
    const result = await this.products.adminList(ctx.auth.actor, page, this.config.pageSize, categoryId);
    ctx.session.adminProductsNav = { page: result.page, categoryId };
    const category = categoryId ? await this.categories.get(ctx.auth.actor, categoryId) : undefined;
    const title = TA.productsTitle(
      result.page + 1,
      result.pageCount,
      result.total,
      category ? escapeHtml(category.name) : undefined,
    );
    await render(ctx, {
      text: result.total === 0 ? `${title}\n\n${TA.noProducts}` : title,
      keyboard: adminProductsKeyboard(result, this.config.currency, categoryId),
    });
  }

  private async toggleProduct(ctx: BotContext, productId: string): Promise<void> {
    this.rateLimit.consume('adminWrite', ctx.from!.id);
    const current = await this.products.adminGet(ctx.auth.actor, productId);
    const updated = await this.products.setActive(ctx.auth.actor, productId, !current.isActive);
    await ctx.answerCbQuery(updated.isActive ? TA.activated : TA.deactivated);
    await this.presenter.showProduct(ctx, productId);
  }

  private async confirmDelete(ctx: BotContext, productId: string): Promise<void> {
    const product = await this.products.adminGet(ctx.auth.actor, productId);
    await render(ctx, {
      text: TA.deleteConfirm(escapeHtml(`${product.brand} — ${product.name}`)),
      keyboard: confirmDeleteKeyboard(productId),
    });
  }

  private async deleteProduct(ctx: BotContext, productId: string): Promise<void> {
    this.rateLimit.consume('adminWrite', ctx.from!.id);
    const outcome = await this.products.delete(ctx.auth.actor, productId);
    await ctx.answerCbQuery(outcome === 'deleted' ? TA.productDeleted : TA.productArchived, { show_alert: true });
    const nav = ctx.session.adminProductsNav;
    await this.showList(ctx, nav?.page ?? 0, nav?.categoryId);
  }

  private async toggleVariant(ctx: BotContext, variantId: string): Promise<void> {
    this.rateLimit.consume('adminWrite', ctx.from!.id);
    const variant = await this.products.getVariant(ctx.auth.actor, variantId);
    const updated = await this.products.setVariantActive(ctx.auth.actor, variantId, !variant.isActive);
    await ctx.answerCbQuery(updated.isActive ? TA.activated : TA.deactivated);
    await this.presenter.showVariant(ctx, variantId);
  }

  private async deleteVariant(ctx: BotContext, variantId: string): Promise<void> {
    this.rateLimit.consume('adminWrite', ctx.from!.id);
    const variant = await this.products.getVariant(ctx.auth.actor, variantId);
    const outcome = await this.products.deleteVariant(ctx.auth.actor, variantId);
    await ctx.answerCbQuery(outcome === 'deleted' ? TA.variantDeleted : TA.variantArchived, { show_alert: true });
    await this.presenter.showProduct(ctx, variant.productId);
  }
}

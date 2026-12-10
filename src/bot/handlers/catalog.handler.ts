import { Injectable } from '@nestjs/common';
import { DomainError } from '../../common/errors/domain-error';
import { escapeHtml } from '../../common/utils/html';
import { AppConfigService } from '../../config/app-config.service';
import { CartService } from '../../modules/cart/cart.service';
import { CategoriesService } from '../../modules/categories/categories.service';
import { ProductsService } from '../../modules/products/products.service';
import { BotContext } from '../bot.types';
import { CB, RX } from '../callbacks';
import { T } from '../i18n/uz';
import { inline, btn } from '../keyboards/common.keyboards';
import { categoriesKeyboard, productKeyboard, productListKeyboard } from '../keyboards/customer.keyboards';
import { RateLimitService } from '../services/rate-limit.service';
import { render } from '../utils/render';
import { productCard } from '../views/product.view';
import { Bot, BotHandler, matchOf } from './handler.types';

@Injectable()
export class CatalogHandler implements BotHandler {
  constructor(
    private readonly categories: CategoriesService,
    private readonly products: ProductsService,
    private readonly cart: CartService,
    private readonly config: AppConfigService,
    private readonly rateLimit: RateLimitService,
  ) {}

  register(bot: Bot): void {
    bot.action(RX.noop, (ctx) => ctx.answerCbQuery());
    bot.action(RX.categories, (ctx) => this.showCategories(ctx));
    bot.action(RX.categoryPage, (ctx) => {
      const m = matchOf(ctx);
      return this.showCategory(ctx, m[1], Number(m[2]));
    });
    bot.action(RX.product, (ctx) => this.showProduct(ctx, matchOf(ctx)[1]));
    bot.action(RX.productBack, (ctx) => this.back(ctx));
    bot.action(RX.addVariant, (ctx) => this.addToCart(ctx, matchOf(ctx)[1]));
    bot.action(RX.searchPage, (ctx) => {
      const nav = ctx.session.nav;
      if (nav?.kind !== 'search') return ctx.answerCbQuery(T.expiredButton);
      return this.showSearch(ctx, nav.query, Number(matchOf(ctx)[1]));
    });
  }

  async showCategories(ctx: BotContext): Promise<void> {
    const categories = await this.categories.listForCustomers();
    if (categories.length === 0) {
      await render(ctx, { text: T.noCategories });
      return;
    }
    await render(ctx, { text: T.chooseCategory, keyboard: categoriesKeyboard(categories) });
  }

  async showCategory(ctx: BotContext, categoryId: string, page: number): Promise<void> {
    const category = await this.categories.findActive(categoryId);
    if (!category) throw new DomainError('NOT_FOUND');
    let result = await this.products.listByCategory(categoryId, page, this.config.pageSize);
    if (result.items.length === 0 && page > 0) {
      result = await this.products.listByCategory(categoryId, 0, this.config.pageSize);
    }
    ctx.session.nav = { kind: 'category', categoryId, page: result.page };
    if (result.items.length === 0) {
      await render(ctx, { text: T.noProductsInCategory, keyboard: inline([[btn('⬅️ Orqaga', CB.categories)]]) });
      return;
    }
    await render(ctx, {
      text: T.categoryProducts(escapeHtml(category.name), result.page + 1, result.pageCount),
      keyboard: productListKeyboard(result, this.config.currency, (p) => CB.categoryPage(categoryId, p)),
    });
  }

  async showSearch(ctx: BotContext, query: string, page: number): Promise<void> {
    const result = await this.products.search(query, page, this.config.pageSize);
    ctx.session.nav = { kind: 'search', query, page: result.page };
    if (result.total === 0) {
      await render(ctx, { text: T.searchEmpty(escapeHtml(query)), keyboard: inline([[btn('📂 Kategoriyalar', CB.categories)]]) });
      return;
    }
    await render(ctx, {
      text: T.searchResults(escapeHtml(query), result.page + 1, result.pageCount),
      keyboard: productListKeyboard(result, this.config.currency, (p) => CB.searchPage(p)),
    });
  }

  async showProduct(ctx: BotContext, productId: string): Promise<void> {
    const product = await this.products.getForCustomer(productId);
    if (!product) {
      await ctx.answerCbQuery(T.productUnavailable, { show_alert: true });
      return;
    }
    await render(ctx, {
      text: productCard(product, this.config.currency),
      keyboard: productKeyboard(product, this.config.currency),
      photo: product.photoFileId,
    });
  }

  private async back(ctx: BotContext): Promise<void> {
    const nav = ctx.session.nav;
    if (nav?.kind === 'category') return this.showCategory(ctx, nav.categoryId, nav.page);
    if (nav?.kind === 'search') return this.showSearch(ctx, nav.query, nav.page);
    return this.showCategories(ctx);
  }

  private async addToCart(ctx: BotContext, variantId: string): Promise<void> {
    this.rateLimit.consume('addToCart', ctx.from!.id);
    const added = await this.cart.add(ctx.auth.user.id, variantId, 1);
    await ctx.answerCbQuery(`${T.addedToCart(added.productName, added.sizeMl)} (${added.quantity} ${T.pcs})`);
  }
}

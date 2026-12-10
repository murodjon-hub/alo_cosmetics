import { Inject, Injectable, Logger } from '@nestjs/common';
import { session, Telegraf } from 'telegraf';
import { message } from 'telegraf/filters';
import type { Contact } from 'telegraf/types';
import { botErrorBoundary } from '../common/filters/bot-exception.filter';
import { AdminPolicy } from '../common/guards/admin-policy.service';
import { escapeHtml } from '../common/utils/html';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';
import { UsersService } from '../modules/users/users.service';
import { TELEGRAF_BOT } from './bot.constants';
import { BotContext, SessionData } from './bot.types';
import { ORDER_FILTER_ALL, RX } from './callbacks';
import { AdminCategoriesHandler, AdminCategoryCreateScene, AdminCategoryRenameScene } from './handlers/admin/admin-categories.handler';
import { AdminMiscHandler } from './handlers/admin/admin-misc.handler';
import { AdminOrdersHandler } from './handlers/admin/admin-orders.handler';
import { AdminProductsHandler } from './handlers/admin/admin-products.handler';
import { CartHandler } from './handlers/cart.handler';
import { CatalogHandler } from './handlers/catalog.handler';
import { Bot, BotHandler } from './handlers/handler.types';
import { CustomerOrdersHandler } from './handlers/orders.handler';
import { BTN, T } from './i18n/uz';
import { TA } from './i18n/uz-admin';
import { contactKeyboard } from './keyboards/customer.keyboards';
import { adminOnly, authMiddleware, callbackGuard, floodGuard, privateChatsOnly } from './middleware/bot.middleware';
import { AdminProductCreateScene } from './scenes/admin-product-create.scene';
import { AdminProductEditScene } from './scenes/admin-product-edit.scene';
import { CheckoutScene } from './scenes/checkout.scene';
import { endFlow, SceneRegistry } from './scenes/flow';
import { SearchScene } from './scenes/search.scene';
import { MenuService } from './services/menu.service';
import { RateLimitService } from './services/rate-limit.service';
import { PrismaSessionStore } from './session/prisma-session.store';
import { clearInlineKeyboard } from './utils/render';

/**
 * Wires the Telegram update pipeline. Order matters:
 *   error boundary → private chats only → flood guard → session → user registration/auth
 *   → callback dedup/auto-answer → commands & menu buttons → inline buttons → scene input → fallback.
 */
@Injectable()
export class BotUpdate {
  private readonly logger = new Logger('Bot');
  readonly sessionStore: PrismaSessionStore;

  constructor(
    @Inject(TELEGRAF_BOT) private readonly bot: Telegraf<BotContext>,
    prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly users: UsersService,
    private readonly adminPolicy: AdminPolicy,
    private readonly rateLimit: RateLimitService,
    private readonly menu: MenuService,
    private readonly scenes: SceneRegistry,
    private readonly catalog: CatalogHandler,
    private readonly cart: CartHandler,
    private readonly customerOrders: CustomerOrdersHandler,
    private readonly checkout: CheckoutScene,
    private readonly search: SearchScene,
    private readonly adminOrders: AdminOrdersHandler,
    private readonly adminProducts: AdminProductsHandler,
    private readonly adminCategories: AdminCategoriesHandler,
    private readonly categoryCreate: AdminCategoryCreateScene,
    private readonly categoryRename: AdminCategoryRenameScene,
    private readonly productCreate: AdminProductCreateScene,
    private readonly productEdit: AdminProductEditScene,
    private readonly adminMisc: AdminMiscHandler,
  ) {
    this.sessionStore = new PrismaSessionStore(prisma);
  }

  register(): void {
    const bot = this.bot as Bot;

    // ---- middleware ----
    bot.use(botErrorBoundary(this.logger));
    bot.use(privateChatsOnly());
    bot.use(floodGuard(this.rateLimit));
    bot.use(
      session<SessionData, BotContext>({
        store: this.sessionStore,
        defaultSession: () => ({}),
        getSessionKey: (ctx) => (ctx.from ? `u:${ctx.from.id}` : undefined),
      }),
    );
    bot.use(authMiddleware(this.users, this.adminPolicy));
    bot.use(callbackGuard(this.rateLimit));

    // ---- scenes ----
    for (const scene of [
      this.checkout,
      this.search,
      this.adminOrders,
      this.productCreate,
      this.productEdit,
      this.categoryCreate,
      this.categoryRename,
    ]) {
      this.scenes.register(scene);
    }

    // ---- commands ----
    bot.start(async (ctx) => {
      endFlow(ctx);
      await this.menu.welcome(ctx);
    });
    bot.command(['menu', 'help'], async (ctx) => {
      endFlow(ctx);
      await this.menu.customerMenu(ctx);
    });
    bot.command('cancel', (ctx) => this.cancel(ctx));
    bot.command(
      'admin',
      adminOnly(async (ctx) => {
        endFlow(ctx);
        await this.menu.adminMenu(ctx);
      }),
    );
    bot.hears(BTN.cancel, (ctx) => this.cancel(ctx));

    // ---- customer menu (reply keyboard) ----
    const fromMenu = (fn: (ctx: BotContext) => Promise<unknown>) => async (ctx: BotContext) => {
      endFlow(ctx); // pressing a menu button always leaves the current dialogue
      await fn(ctx);
    };
    bot.hears(BTN.products, fromMenu((ctx) => this.catalog.showCategories(ctx)));
    bot.hears(BTN.search, fromMenu((ctx) => this.search.enter(ctx)));
    bot.hears(BTN.cart, fromMenu((ctx) => this.cart.showCart(ctx)));
    bot.hears(BTN.myOrders, fromMenu((ctx) => this.customerOrders.showList(ctx, 0)));
    bot.hears(BTN.contact, fromMenu((ctx) => this.showContact(ctx)));
    bot.hears(BTN.adminPanel, adminOnly(fromMenu((ctx) => this.menu.adminMenu(ctx))));

    // ---- admin menu (reply keyboard) ----
    bot.hears(BTN.aOrders, adminOnly(fromMenu((ctx) => this.adminOrders.showList(ctx, ORDER_FILTER_ALL, 0))));
    bot.hears(BTN.aNewOrders, adminOnly(fromMenu((ctx) => this.adminOrders.showList(ctx, 'P', 0))));
    bot.hears(BTN.aProducts, adminOnly(fromMenu((ctx) => this.adminProducts.showList(ctx, 0))));
    bot.hears(BTN.aCategories, adminOnly(fromMenu((ctx) => this.adminCategories.showList(ctx))));
    bot.hears(BTN.aCustomers, adminOnly(fromMenu((ctx) => this.adminMisc.showCustomers(ctx, 0))));
    bot.hears(BTN.aStats, adminOnly(fromMenu((ctx) => this.adminMisc.showStats(ctx))));
    bot.hears(BTN.aSettings, adminOnly(fromMenu((ctx) => this.adminMisc.showSettings(ctx))));
    bot.hears(BTN.aExit, fromMenu((ctx) => this.menu.customerMenu(ctx, TA.leftAdmin)));

    // ---- generic inline buttons ----
    bot.action(RX.home, async (ctx) => {
      endFlow(ctx);
      await this.menu.customerMenu(ctx);
    });
    bot.action(RX.searchCancel, (ctx) => this.cancel(ctx));
    bot.action(RX.aFlowCancel, (ctx) => this.cancel(ctx));

    // ---- feature handlers ----
    const handlers: BotHandler[] = [
      this.catalog,
      this.cart,
      this.checkout,
      this.customerOrders,
      this.adminOrders,
      this.adminProducts,
      this.adminCategories,
      this.categoryCreate,
      this.categoryRename,
      this.adminMisc,
    ];
    for (const handler of handlers) handler.register(bot);

    // ---- free-form input → active scene ----
    bot.on(message('contact'), (ctx) => this.routeInput(ctx, { kind: 'contact', contact: ctx.message.contact }));
    bot.on(message('photo'), (ctx) => {
      const photos = ctx.message.photo;
      return this.routeInput(ctx, { kind: 'photo', fileId: photos[photos.length - 1].file_id });
    });
    bot.on(message('text'), (ctx) => this.routeInput(ctx, { kind: 'text', text: ctx.message.text }));

    // ---- fallbacks ----
    bot.on('callback_query', (ctx) => ctx.answerCbQuery(T.expiredButton));
    bot.on('message', (ctx) => this.menu.customerMenu(ctx, T.unknownCommand));
  }

  private async routeInput(
    ctx: BotContext,
    input: { kind: 'text'; text: string } | { kind: 'contact'; contact: Contact } | { kind: 'photo'; fileId: string },
  ): Promise<void> {
    const flow = ctx.session.flow;
    const scene = flow ? this.scenes.get(flow.id) : undefined;
    if (!flow || !scene) {
      if (flow) endFlow(ctx);
      if (input.kind === 'text' && input.text.startsWith('/')) {
        await this.menu.customerMenu(ctx, T.unknownCommand);
        return;
      }
      await this.menu.menuFor(ctx, T.unknownCommand, false);
      return;
    }
    if (scene.adminOnly && !ctx.auth.isAdmin) {
      endFlow(ctx);
      await ctx.reply(T.forbidden);
      return;
    }
    switch (input.kind) {
      case 'text':
        await scene.onText(ctx, input.text);
        return;
      case 'contact':
        if (scene.onContact) await scene.onContact(ctx, input.contact);
        else await ctx.reply(T.unknownCommand);
        return;
      case 'photo':
        if (scene.onPhoto) await scene.onPhoto(ctx, input.fileId);
        else await ctx.reply(T.unknownCommand);
        return;
    }
  }

  private async cancel(ctx: BotContext): Promise<void> {
    const flow = ctx.session.flow;
    const scene = flow ? this.scenes.get(flow.id) : undefined;
    if (scene) {
      await scene.onCancel(ctx);
      return;
    }
    endFlow(ctx);
    if (ctx.callbackQuery) {
      await clearInlineKeyboard(ctx);
      await ctx.answerCbQuery(T.cancelled);
      return;
    }
    await this.menu.menuFor(ctx, T.cancelled, false);
  }

  private async showContact(ctx: BotContext): Promise<void> {
    const shop = this.config.shop;
    await ctx.reply(
      T.contact(escapeHtml(shop.name), escapeHtml(shop.phone ?? ''), shop.username, escapeHtml(shop.hours ?? '')),
      { parse_mode: 'HTML', reply_markup: contactKeyboard(shop.username) },
    );
  }
}

import { Injectable } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { DomainError } from '../../../common/errors/domain-error';
import { cleanText } from '../../../common/utils/html';
import { AppConfigService } from '../../../config/app-config.service';
import { formatOrderNumber } from '../../../modules/orders/order-status';
import { OrdersService } from '../../../modules/orders/orders.service';
import { BotContext } from '../../bot.types';
import { ORDER_FILTER_ALL, RX, statusFromCode } from '../../callbacks';
import { STATUS_LABEL, T } from '../../i18n/uz';
import { TA } from '../../i18n/uz-admin';
import { adminOrderKeyboard, adminOrdersKeyboard, flowCancelKeyboard } from '../../keyboards/admin.keyboards';
import { adminOnly } from '../../middleware/bot.middleware';
import { activeFlow, endFlow, Scene, startFlow } from '../../scenes/flow';
import { MenuService } from '../../services/menu.service';
import { RateLimitService } from '../../services/rate-limit.service';
import { render, send } from '../../utils/render';
import { adminOrderText } from '../../views/order.view';
import { Bot, BotHandler, matchOf } from '../handler.types';

/** Admin order management + the "cancel with reason" scene. */
@Injectable()
export class AdminOrdersHandler implements BotHandler, Scene {
  readonly id = 'adminOrderCancel' as const;
  readonly adminOnly = true;

  constructor(
    private readonly orders: OrdersService,
    private readonly config: AppConfigService,
    private readonly rateLimit: RateLimitService,
    private readonly menu: MenuService,
  ) {}

  register(bot: Bot): void {
    bot.action(
      RX.aOrders,
      adminOnly((ctx) => {
        const m = matchOf(ctx);
        return this.showList(ctx, m[1], Number(m[2]));
      }),
    );
    bot.action(RX.aOrder, adminOnly((ctx) => this.showOrder(ctx, matchOf(ctx)[1])));
    bot.action(
      RX.aOrderStatus,
      adminOnly((ctx) => {
        const m = matchOf(ctx);
        return this.changeStatus(ctx, m[1], m[2]);
      }),
    );
  }

  async showList(ctx: BotContext, filter: string, page: number): Promise<void> {
    const status = filter === ORDER_FILTER_ALL ? undefined : statusFromCode(filter);
    const effectiveFilter = status ? filter : ORDER_FILTER_ALL;
    const result = await this.orders.adminList(ctx.auth.actor, { status }, page, this.config.pageSize);
    ctx.session.adminOrdersNav = { filter: effectiveFilter, page: result.page };
    const label = status ? (status === OrderStatus.PENDING ? TA.ordersNew : STATUS_LABEL[status]) : TA.ordersAll;
    await render(ctx, {
      text: result.total === 0 ? `${TA.ordersTitle(label, 1, 1, 0)}\n\n${TA.noOrders}` : TA.ordersTitle(label, result.page + 1, result.pageCount, result.total),
      keyboard: adminOrdersKeyboard(result, effectiveFilter, this.config.currency),
    });
  }

  async showOrder(ctx: BotContext, orderId: string): Promise<void> {
    const order = await this.orders.adminGet(ctx.auth.actor, orderId);
    await render(ctx, { text: adminOrderText(order, this.config.currency), keyboard: adminOrderKeyboard(order) });
  }

  private async changeStatus(ctx: BotContext, orderId: string, code: string): Promise<void> {
    const to = statusFromCode(code);
    if (!to) throw new DomainError('VALIDATION');
    if (to === OrderStatus.CANCELLED) {
      const order = await this.orders.adminGet(ctx.auth.actor, orderId);
      startFlow(ctx, this.id, 'reason', { orderId, orderNumber: order.orderNumber });
      await ctx.reply(TA.cancelReasonPrompt(formatOrderNumber(order.orderNumber)), {
        parse_mode: 'HTML',
        reply_markup: flowCancelKeyboard(),
      });
      return;
    }
    this.rateLimit.consume('adminWrite', ctx.from!.id);
    const result = await this.orders.changeStatus(ctx.auth.actor, orderId, to);
    await ctx.answerCbQuery(TA.statusChanged(formatOrderNumber(result.order.orderNumber), STATUS_LABEL[to]));
    await render(ctx, { text: adminOrderText(result.order, this.config.currency), keyboard: adminOrderKeyboard(result.order) });
  }

  // ----------------------------- cancel scene -----------------------------

  async onText(ctx: BotContext, text: string): Promise<void> {
    const flow = activeFlow(ctx, this.id, 'reason');
    if (!flow) return;
    const reason = cleanText(text);
    if (reason.length < 3) {
      await ctx.reply(TA.invalidReason, { reply_markup: flowCancelKeyboard() });
      return;
    }
    this.rateLimit.consume('adminWrite', ctx.from!.id);
    const orderId = flow.data.orderId as string;
    endFlow(ctx);
    const result = await this.orders.changeStatus(ctx.auth.actor, orderId, OrderStatus.CANCELLED, reason.slice(0, 500));
    await ctx.reply(TA.statusChanged(formatOrderNumber(result.order.orderNumber), STATUS_LABEL.CANCELLED));
    await send(ctx, { text: adminOrderText(result.order, this.config.currency), keyboard: adminOrderKeyboard(result.order) });
  }

  async onCancel(ctx: BotContext): Promise<void> {
    endFlow(ctx);
    await this.menu.adminMenu(ctx, T.cancelled);
  }
}

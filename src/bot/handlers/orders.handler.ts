import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { OrdersService } from '../../modules/orders/orders.service';
import { BotContext } from '../bot.types';
import { RX } from '../callbacks';
import { T } from '../i18n/uz';
import { myOrderKeyboard, myOrdersKeyboard } from '../keyboards/customer.keyboards';
import { render } from '../utils/render';
import { customerOrderText } from '../views/order.view';
import { Bot, BotHandler, matchOf } from './handler.types';

/** "📦 Buyurtmalarim": customers see only their own orders (enforced in OrdersService). */
@Injectable()
export class CustomerOrdersHandler implements BotHandler {
  constructor(
    private readonly orders: OrdersService,
    private readonly config: AppConfigService,
  ) {}

  register(bot: Bot): void {
    bot.action(RX.myOrders, (ctx) => this.showList(ctx, Number(matchOf(ctx)[1])));
    bot.action(RX.myOrder, (ctx) => this.showOrder(ctx, matchOf(ctx)[1]));
  }

  async showList(ctx: BotContext, page: number): Promise<void> {
    const result = await this.orders.listForUser(ctx.auth.user.id, page, this.config.pageSize);
    if (result.total === 0) {
      await render(ctx, { text: T.noOrders });
      return;
    }
    await render(ctx, {
      text: T.myOrdersTitle(result.page + 1, result.pageCount),
      keyboard: myOrdersKeyboard(result, this.config.currency),
    });
  }

  private async showOrder(ctx: BotContext, orderId: string): Promise<void> {
    const order = await this.orders.getForUser(ctx.auth.user.id, orderId);
    await render(ctx, { text: customerOrderText(order, this.config.currency), keyboard: myOrderKeyboard() });
  }
}

import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { CartService } from '../../modules/cart/cart.service';
import { BotContext } from '../bot.types';
import { RX } from '../callbacks';
import { T } from '../i18n/uz';
import { cartKeyboard } from '../keyboards/customer.keyboards';
import { render } from '../utils/render';
import { cartText } from '../views/order.view';
import { Bot, BotHandler, matchOf } from './handler.types';

@Injectable()
export class CartHandler implements BotHandler {
  constructor(
    private readonly cart: CartService,
    private readonly config: AppConfigService,
  ) {}

  register(bot: Bot): void {
    bot.action(RX.cart, (ctx) => this.showCart(ctx));
    bot.action(RX.cartInc, async (ctx) => {
      await this.cart.changeQuantity(ctx.auth.user.id, matchOf(ctx)[1], +1);
      await ctx.answerCbQuery(T.quantityUpdated);
      await this.showCart(ctx);
    });
    bot.action(RX.cartDec, async (ctx) => {
      await this.cart.changeQuantity(ctx.auth.user.id, matchOf(ctx)[1], -1);
      await ctx.answerCbQuery(T.quantityUpdated);
      await this.showCart(ctx);
    });
    bot.action(RX.cartDel, async (ctx) => {
      await this.cart.remove(ctx.auth.user.id, matchOf(ctx)[1]);
      await ctx.answerCbQuery(T.itemRemoved);
      await this.showCart(ctx);
    });
    bot.action(RX.cartClear, async (ctx) => {
      await this.cart.clear(ctx.auth.user.id);
      await ctx.answerCbQuery(T.cartCleared);
      await this.showCart(ctx);
    });
  }

  async showCart(ctx: BotContext): Promise<void> {
    const view = await this.cart.getCart(ctx.auth.user.id);
    await render(ctx, { text: cartText(view, this.config.currency), keyboard: cartKeyboard(view) });
  }
}

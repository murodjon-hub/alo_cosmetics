import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Markup } from 'telegraf';
import type { Contact } from 'telegraf/types';
import { DomainError, isDomainError } from '../../common/errors/domain-error';
import { cleanText } from '../../common/utils/html';
import { normalizePhone } from '../../common/utils/validate';
import { AppConfigService } from '../../config/app-config.service';
import { CartService } from '../../modules/cart/cart.service';
import { formatOrderNumber } from '../../modules/orders/order-status';
import { OrdersService } from '../../modules/orders/orders.service';
import { UsersService } from '../../modules/users/users.service';
import { BotContext } from '../bot.types';
import { CB, RX } from '../callbacks';
import { Bot, BotHandler } from '../handlers/handler.types';
import { domainErrorMessage } from '../i18n/errors';
import { BTN, T } from '../i18n/uz';
import { btn, inline, inputKeyboard } from '../keyboards/common.keyboards';
import { checkoutConfirmKeyboard } from '../keyboards/customer.keyboards';
import { MenuService } from '../services/menu.service';
import { RateLimitService } from '../services/rate-limit.service';
import { clearInlineKeyboard, replyWithKeyboard } from '../utils/render';
import { checkoutSummaryText, CheckoutDraft } from '../views/order.view';
import { activeFlow, endFlow, Scene, setStep, startFlow } from './flow';

type Step = 'name' | 'phone' | 'address' | 'note' | 'confirm';

interface CheckoutData extends Partial<CheckoutDraft> {
  idempotencyKey?: string;
  expectedTotal?: number;
}

@Injectable()
export class CheckoutScene implements Scene, BotHandler {
  readonly id = 'checkout' as const;
  readonly adminOnly = false;

  constructor(
    private readonly cart: CartService,
    private readonly orders: OrdersService,
    private readonly users: UsersService,
    private readonly config: AppConfigService,
    private readonly menu: MenuService,
    private readonly rateLimit: RateLimitService,
  ) {}

  register(bot: Bot): void {
    bot.action(RX.checkout, (ctx) => this.enter(ctx));
    bot.action(RX.checkoutSkipNote, async (ctx) => {
      if (!activeFlow(ctx, this.id, 'note')) return ctx.answerCbQuery(T.expiredButton);
      await clearInlineKeyboard(ctx);
      await this.showSummary(ctx, undefined);
    });
    bot.action(RX.checkoutConfirm, (ctx) => this.confirm(ctx));
    bot.action(RX.checkoutCancel, async (ctx) => {
      await clearInlineKeyboard(ctx);
      await this.onCancel(ctx);
    });
  }

  async enter(ctx: BotContext): Promise<void> {
    const cart = await this.cart.getCart(ctx.auth.user.id);
    if (cart.lines.length === 0) throw new DomainError('CART_EMPTY');
    if (cart.hasUnavailable) throw new DomainError('CART_CHANGED');
    // Fresh profile: last used name/phone are offered as one-tap answers.
    const user = (await this.users.findByTelegramId(ctx.auth.user.telegramId)) ?? ctx.auth.user;
    startFlow(ctx, this.id, 'name', { suggestedPhone: user.phone ?? undefined });
    await replyWithKeyboard(ctx, T.checkoutName, inputKeyboard(user.fullName ? [user.fullName] : []));
  }

  async onText(ctx: BotContext, text: string): Promise<void> {
    const flow = ctx.session.flow!;
    const step = flow.step as Step;
    const value = cleanText(text);

    switch (step) {
      case 'name': {
        if (value.length < 2 || value.length > 128) return void (await ctx.reply(T.invalidName));
        setStep(ctx, 'phone', { customerName: value });
        await this.askPhone(ctx, flow.data.suggestedPhone as string | undefined);
        return;
      }
      case 'phone': {
        const phone = normalizePhone(value);
        if (!phone) return void (await ctx.reply(T.invalidPhone));
        await this.acceptPhone(ctx, phone);
        return;
      }
      case 'address': {
        if (value.length < 5 || value.length > 500) return void (await ctx.reply(T.invalidAddress));
        setStep(ctx, 'note', { address: value });
        await ctx.reply(T.checkoutNote, {
          parse_mode: 'HTML',
          reply_markup: inline([[btn(BTN.skip, CB.checkoutSkipNote)]]),
        });
        return;
      }
      case 'note': {
        if (value.length > 500) return void (await ctx.reply(T.invalidNote));
        await this.showSummary(ctx, value || undefined);
        return;
      }
      case 'confirm':
        await ctx.reply(T.checkoutConfirmQuestion);
        return;
    }
  }

  async onContact(ctx: BotContext, contact: Contact): Promise<void> {
    if (!activeFlow(ctx, this.id, 'phone')) {
      await ctx.reply(T.unknownCommand);
      return;
    }
    // Only accept the user's own contact card (not a forwarded third-party contact).
    if (contact.user_id !== ctx.from?.id) {
      await ctx.reply(T.foreignContact);
      return;
    }
    const raw = contact.phone_number.startsWith('+') ? contact.phone_number : `+${contact.phone_number}`;
    const phone = normalizePhone(raw);
    if (!phone) {
      await ctx.reply(T.invalidPhone);
      return;
    }
    await this.acceptPhone(ctx, phone);
  }

  async onCancel(ctx: BotContext): Promise<void> {
    endFlow(ctx);
    await this.menu.customerMenu(ctx, T.checkoutCancelled);
  }

  private async askPhone(ctx: BotContext, suggested?: string): Promise<void> {
    const rows = [[Markup.button.contactRequest(BTN.shareContact)], ...(suggested ? [[Markup.button.text(suggested)]] : [])];
    await replyWithKeyboard(ctx, T.checkoutPhone, Markup.keyboard([...rows, [Markup.button.text(BTN.cancel)]]).resize());
  }

  private async acceptPhone(ctx: BotContext, phone: string): Promise<void> {
    setStep(ctx, 'address', { phone });
    await replyWithKeyboard(ctx, T.checkoutAddress, inputKeyboard());
  }

  private async showSummary(ctx: BotContext, note: string | undefined): Promise<void> {
    const data = ctx.session.flow!.data as CheckoutData;
    const cart = await this.cart.getCart(ctx.auth.user.id);
    if (cart.lines.length === 0 || cart.hasUnavailable) {
      endFlow(ctx);
      await this.menu.customerMenu(ctx, domainErrorMessage(new DomainError(cart.lines.length ? 'CART_CHANGED' : 'CART_EMPTY')));
      return;
    }
    const draft: CheckoutDraft = {
      customerName: data.customerName!,
      phone: data.phone!,
      address: data.address!,
      note,
    };
    // New key per summary: a confirmed summary can never create a second order.
    setStep(ctx, 'confirm', { note, idempotencyKey: randomUUID().replace(/-/g, ''), expectedTotal: cart.total });
    await ctx.reply(checkoutSummaryText(cart, draft, this.config.currency), {
      parse_mode: 'HTML',
      reply_markup: checkoutConfirmKeyboard(),
    });
  }

  private async confirm(ctx: BotContext): Promise<void> {
    const flow = activeFlow(ctx, this.id, 'confirm');
    if (!flow) {
      await clearInlineKeyboard(ctx);
      await ctx.answerCbQuery(T.checkoutExpired, { show_alert: true });
      return;
    }
    this.rateLimit.consume('checkout', ctx.from!.id);
    const data = flow.data as CheckoutData;
    await ctx.answerCbQuery(T.orderProcessing);

    try {
      const result = await this.rateLimit.userLock.run(`checkout:${ctx.auth.user.id}`, () =>
        this.orders.checkout(
          ctx.auth.user.id,
          { customerName: data.customerName!, phone: data.phone!, address: data.address!, note: data.note },
          data.idempotencyKey!,
          data.expectedTotal,
        ),
      );
      endFlow(ctx);
      await clearInlineKeyboard(ctx);
      const num = formatOrderNumber(result.order.orderNumber);
      await this.menu.customerMenu(ctx, result.created ? T.orderPlaced(num) : T.orderAlreadyPlaced(num));
    } catch (err) {
      if (!isDomainError(err) || err.code === 'RATE_LIMITED') throw err;
      // Cart/stock changed: end the dialogue so the customer can review the cart.
      endFlow(ctx);
      await clearInlineKeyboard(ctx);
      await this.menu.customerMenu(ctx, domainErrorMessage(err));
    }
  }
}

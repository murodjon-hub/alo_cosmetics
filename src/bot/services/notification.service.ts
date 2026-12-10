import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import type { Telegraf } from 'telegraf';
import type { InlineKeyboardMarkup } from 'telegraf/types';
import { escapeHtml } from '../../common/utils/html';
import { safeErrorSerializer } from '../../common/utils/log-redact';
import { AppConfigService } from '../../config/app-config.service';
import { OrderCreatedEvent, OrderEvents, OrderStatusChangedEvent } from '../../modules/orders/order-events';
import { formatOrderNumber } from '../../modules/orders/order-status';
import { UsersService } from '../../modules/users/users.service';
import { TELEGRAF_BOT } from '../bot.constants';
import { BotContext } from '../bot.types';
import { CB } from '../callbacks';
import { STATUS_CUSTOMER_MESSAGE, STATUS_LABEL, T } from '../i18n/uz';
import { adminOrderKeyboard } from '../keyboards/admin.keyboards';
import { btn, inline } from '../keyboards/common.keyboards';
import { isUserUnreachable } from '../utils/telegram-errors';
import { adminOrderText } from '../views/order.view';

/**
 * Push notifications triggered by committed order events:
 *  - new order  → every admin in ADMIN_TELEGRAM_IDS (with action buttons);
 *  - status change → the customer who owns the order (exactly one message per change).
 * Failures never affect the order itself.
 */
@Injectable()
export class NotificationService implements OnModuleInit {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    @Inject(TELEGRAF_BOT) private readonly bot: Telegraf<BotContext>,
    private readonly events: OrderEvents,
    private readonly users: UsersService,
    private readonly config: AppConfigService,
  ) {}

  onModuleInit(): void {
    this.events.onCreated((e) => this.notifyAdminsAboutNewOrder(e));
    this.events.onStatusChanged((e) => this.notifyCustomerAboutStatus(e));
  }

  async notifyAdminsAboutNewOrder({ order }: OrderCreatedEvent): Promise<void> {
    const text = `🆕 <b>YANGI BUYURTMA!</b>\n\n${adminOrderText(order, this.config.currency)}`;
    const keyboard = adminOrderKeyboard(order, false);
    await Promise.all(
      [...this.config.adminTelegramIds].map((adminId) => this.sendSafe(adminId, text, keyboard, false)),
    );
  }

  async notifyCustomerAboutStatus({ order, to }: OrderStatusChangedEvent): Promise<void> {
    let body = STATUS_CUSTOMER_MESSAGE[to];
    if (to === OrderStatus.CANCELLED && order.cancelReason) {
      body += `\nSabab: ${escapeHtml(order.cancelReason)}`;
    }
    const text = T.orderStatusChanged(formatOrderNumber(order.orderNumber), STATUS_LABEL[to], body);
    const keyboard = inline([[btn('📄 Batafsil', CB.myOrder(order.id))]]);
    await this.sendSafe(order.user.telegramId, text, keyboard, true);
  }

  /** Chat confirmation for orders placed in the Mini App (the chat flow replies itself). */
  async notifyCustomerOrderPlaced(order: { orderNumber: number; user: { telegramId: bigint }; id: string }): Promise<void> {
    const keyboard = inline([[btn('📄 Batafsil', CB.myOrder(order.id))]]);
    await this.sendSafe(order.user.telegramId, T.orderPlaced(formatOrderNumber(order.orderNumber)), keyboard, true);
  }

  private async sendSafe(
    chatId: bigint,
    text: string,
    keyboard: InlineKeyboardMarkup,
    isCustomer: boolean,
  ): Promise<void> {
    try {
      // Telegram user IDs fit in 52 bits, so Number() is exact.
      await this.bot.telegram.sendMessage(Number(chatId), text, {
        parse_mode: 'HTML',
        reply_markup: keyboard,
        link_preview_options: { is_disabled: true },
      });
    } catch (err) {
      if (isUserUnreachable(err)) {
        if (isCustomer) await this.users.markBlocked(chatId).catch(() => undefined);
        this.logger.warn({ recipient: isCustomer ? 'customer' : 'admin' }, 'Notification recipient unreachable');
        return;
      }
      this.logger.error({ err: safeErrorSerializer(err) }, 'Failed to send notification');
    }
  }
}

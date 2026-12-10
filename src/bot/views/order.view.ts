import { Order, OrderStatus } from '@prisma/client';
import { escapeHtml, truncate } from '../../common/utils/html';
import { formatMoney } from '../../common/utils/money';
import { CurrencyConfig } from '../../config/app-config.service';
import { CartView } from '../../modules/cart/cart.service';
import { formatOrderNumber } from '../../modules/orders/order-status';
import { OrderDetails } from '../../modules/orders/orders.service';
import { STATUS_LABEL, T } from '../i18n/uz';
import { TA } from '../i18n/uz-admin';

export interface CheckoutDraft {
  customerName: string;
  phone: string;
  address: string;
  note?: string;
}

let displayTimezone = 'Asia/Tashkent';

/** Set once at startup from the TIMEZONE environment variable. */
export function setDisplayTimezone(tz: string): void {
  displayTimezone = tz;
}

export function formatDate(d: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: displayTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(d)
    .replace(',', '');
}

export function cartText(cart: CartView, currency: CurrencyConfig): string {
  if (cart.lines.length === 0) return T.cartEmpty;
  const lines = cart.lines.map(
    (l, i) =>
      `${i + 1}. ${l.available ? '' : '⚠️ '}<b>${escapeHtml(l.brand)} — ${escapeHtml(l.productName)}</b> (${l.sizeMl} ml)\n` +
      `    ${l.quantity} × ${formatMoney(l.unitPrice, currency)} = <b>${formatMoney(l.lineTotal, currency)}</b>`,
  );
  return [
    T.cartTitle,
    '',
    ...lines,
    '',
    `💰 <b>${T.cartTotal}: ${formatMoney(cart.total, currency)}</b>`,
    ...(cart.hasUnavailable ? ['', T.cartUnavailableNote] : []),
  ].join('\n');
}

export function checkoutSummaryText(cart: CartView, draft: CheckoutDraft, currency: CurrencyConfig): string {
  const items = cart.lines.map(
    (l) =>
      `• ${escapeHtml(l.brand)} — ${escapeHtml(l.productName)} (${l.sizeMl} ml) × ${l.quantity} = ${formatMoney(l.lineTotal, currency)}`,
  );
  return [
    T.checkoutSummaryTitle,
    '',
    ...items,
    '',
    `💰 <b>Jami: ${formatMoney(cart.total, currency)}</b>`,
    T.paymentCash,
    '',
    `👤 ${escapeHtml(draft.customerName)}`,
    `📱 ${escapeHtml(draft.phone)}`,
    `📍 ${escapeHtml(draft.address)}`,
    ...(draft.note ? [`📝 ${escapeHtml(draft.note)}`] : []),
    '',
    T.checkoutConfirmQuestion,
  ].join('\n');
}

function itemsBlock(order: OrderDetails, currency: CurrencyConfig): string[] {
  return order.items.map(
    (i) =>
      `• ${escapeHtml(i.brand)} — ${escapeHtml(i.productName)} (${i.sizeMl} ml) × ${i.quantity} = ${formatMoney(i.lineTotal, currency)}`,
  );
}

function currencyOf(order: Order, fallback: CurrencyConfig): CurrencyConfig {
  return order.currency === fallback.code ? fallback : { code: order.currency, decimals: fallback.decimals };
}

export function orderListLabel(order: Order, currency: CurrencyConfig): string {
  const c = currencyOf(order, currency);
  const status = STATUS_LABEL[order.status].split(' ')[0]; // emoji only, keeps the button short
  return `${status} ${formatOrderNumber(order.orderNumber)} · ${formatMoney(order.totalAmount, c)} · ${formatDate(order.createdAt).slice(0, 10)}`;
}

/** Order details for the customer who placed it. */
export function customerOrderText(order: OrderDetails, currency: CurrencyConfig): string {
  const c = currencyOf(order, currency);
  return [
    `🧾 <b>Buyurtma ${formatOrderNumber(order.orderNumber)}</b>`,
    `📅 ${formatDate(order.createdAt)}`,
    `Holat: <b>${STATUS_LABEL[order.status]}</b>`,
    ...(order.status === OrderStatus.CANCELLED && order.cancelReason
      ? [`Sabab: ${escapeHtml(order.cancelReason)}`]
      : []),
    '',
    ...itemsBlock(order, c),
    '',
    `💰 <b>Jami: ${formatMoney(order.totalAmount, c)}</b>`,
    T.paymentCash,
    '',
    `👤 ${escapeHtml(order.customerName)}`,
    `📱 ${escapeHtml(order.phone)}`,
    `📍 ${escapeHtml(order.address)}`,
    ...(order.note ? [`📝 ${escapeHtml(order.note)}`] : []),
  ].join('\n');
}

/** Order details for admins: customer contact links and status history. */
export function adminOrderText(order: OrderDetails, currency: CurrencyConfig): string {
  const c = currencyOf(order, currency);
  const u = order.user;
  const tgName = escapeHtml([u.firstName, u.lastName].filter(Boolean).join(' ') || 'Mijoz');
  const history = order.statusHistory.slice(-15).map(
    (h) =>
      `• ${formatDate(h.createdAt)} — ${STATUS_LABEL[h.toStatus]}${h.reason ? ` (${escapeHtml(truncate(h.reason, 100))})` : ''}`,
  );
  return [
    `🧾 <b>Buyurtma ${formatOrderNumber(order.orderNumber)}</b>`,
    `📅 ${formatDate(order.createdAt)}`,
    `Holat: <b>${STATUS_LABEL[order.status]}</b>`,
    ...(order.cancelReason ? [`${TA.cancelReason}: ${escapeHtml(order.cancelReason)}`] : []),
    '',
    ...itemsBlock(order, c),
    '',
    `💰 <b>Jami: ${formatMoney(order.totalAmount, c)}</b> (naqd)`,
    '',
    `👤 ${escapeHtml(order.customerName)}`,
    `📱 <code>${escapeHtml(order.phone)}</code>`,
    `📍 ${escapeHtml(order.address)}`,
    ...(order.note ? [`📝 ${escapeHtml(order.note)}`] : []),
    `💬 <a href="tg://user?id=${u.telegramId.toString()}">${tgName}</a>${u.username ? ` (@${escapeHtml(u.username)})` : ''}`,
    '',
    TA.history,
    ...history,
  ].join('\n');
}

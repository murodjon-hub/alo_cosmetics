import { OrderStatus } from '@prisma/client';
import { escapeHtml } from '../../common/utils/html';
import { formatMoney } from '../../common/utils/money';
import { CurrencyConfig } from '../../config/app-config.service';
import { SettingsSnapshot } from '../../modules/admin/admin-settings.service';
import { StatisticsOverview } from '../../modules/statistics/statistics.service';
import { CustomerSummary } from '../../modules/users/users.service';
import { STATUS_LABEL } from '../i18n/uz';
import { TA } from '../i18n/uz-admin';
import { formatDate } from './order.view';

export function statsText(s: StatisticsOverview, currency: CurrencyConfig): string {
  const status = (st: OrderStatus) => `${STATUS_LABEL[st]}: <b>${s.byStatus[st]}</b>`;
  const best = s.bestSellers.length
    ? s.bestSellers.map(
        (b, i) =>
          `${i + 1}. ${escapeHtml(b.brand)} — ${escapeHtml(b.productName)}: <b>${b.quantity}</b> ta (${formatMoney(b.revenue, currency)})`,
      )
    : ['—'];
  return [
    TA.statsTitle,
    '',
    `👥 Mijozlar: <b>${s.totalCustomers}</b>`,
    `🧾 Jami buyurtmalar: <b>${s.totalOrders}</b>`,
    '',
    status(OrderStatus.PENDING),
    status(OrderStatus.CONFIRMED),
    status(OrderStatus.CONTACTED),
    status(OrderStatus.SHIPPING),
    status(OrderStatus.DELIVERED),
    status(OrderStatus.CANCELLED),
    '',
    `💰 Yetkazilgan savdo: <b>${formatMoney(s.deliveredSales, currency)}</b>`,
    '<i>(faqat yetkazib berilgan buyurtmalar hisoblanadi)</i>',
    '',
    '🏆 <b>Eng ko‘p sotilganlar:</b>',
    ...best,
  ].join('\n');
}

export function settingsText(s: SettingsSnapshot): string {
  return [
    TA.settingsTitle,
    '',
    `🏪 Do‘kon: <b>${escapeHtml(s.shopName)}</b>`,
    `💱 Valyuta: <b>${escapeHtml(s.currency)}</b> (kasr xonalari: ${s.currencyDecimals})`,
    `💵 To‘lov usuli: naqd (yetkazib berilganda)`,
    `👮 Administratorlar soni: <b>${s.adminCount}</b>`,
    `🤖 Rejim: <b>${escapeHtml(s.botMode)}</b> · ${escapeHtml(s.environment)}`,
    `☎️ Aloqa telefoni: ${escapeHtml(s.contactPhone ?? '—')}`,
    `💬 Aloqa Telegram: ${s.contactUsername ? `@${escapeHtml(s.contactUsername)}` : '—'}`,
    `🕐 Ish vaqti: ${escapeHtml(s.contactHours ?? '—')}`,
    `📄 Sahifadagi elementlar: ${s.pageSize}`,
    `🔢 Bitta mahsulot uchun maksimal miqdor: ${s.maxCartItemQuantity}`,
    '',
    `<i>${TA.settingsNote}</i>`,
  ].join('\n');
}

export function customerText(c: CustomerSummary, currency: CurrencyConfig): string {
  const u = c.user;
  const tgName = escapeHtml([u.firstName, u.lastName].filter(Boolean).join(' ') || 'Mijoz');
  return [
    `👤 <b>${escapeHtml(u.fullName ?? tgName)}</b>`,
    `💬 <a href="tg://user?id=${u.telegramId.toString()}">${tgName}</a>${u.username ? ` (@${escapeHtml(u.username)})` : ''}`,
    `📱 ${u.phone ? `<code>${escapeHtml(u.phone)}</code>` : '—'}`,
    `📅 Ro‘yxatdan o‘tgan: ${formatDate(u.createdAt)}`,
    `🧾 Buyurtmalar: <b>${c.orderCount}</b>`,
    `💰 Yetkazilgan xaridlar: <b>${formatMoney(c.deliveredTotal, currency)}</b>`,
    ...(u.isBlocked ? ['🚫 Botni bloklagan'] : []),
  ].join('\n');
}

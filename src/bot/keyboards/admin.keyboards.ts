import { Category, Order, User } from '@prisma/client';
import { Markup } from 'telegraf';
import type { InlineKeyboardMarkup } from 'telegraf/types';
import { formatMoney } from '../../common/utils/money';
import { Page } from '../../common/utils/pagination';
import { CurrencyConfig } from '../../config/app-config.service';
import { CategoryWithCount } from '../../modules/categories/categories.service';
import { nextStatuses } from '../../modules/orders/order-status';
import { OrderDetails } from '../../modules/orders/orders.service';
import { ProductWithVariants } from '../../modules/products/products.service';
import { CB, ORDER_FILTER_ALL } from '../callbacks';
import { BTN, STATUS_ACTION, STATUS_LABEL } from '../i18n/uz';
import { TA } from '../i18n/uz-admin';
import { orderListLabel } from '../views/order.view';
import { productButtonLabel } from '../views/product.view';
import { btn, inline, paginationRow, Row } from './common.keyboards';

export function adminMainMenu() {
  return Markup.keyboard([
    [BTN.aNewOrders, BTN.aOrders],
    [BTN.aProducts, BTN.aCategories],
    [BTN.aCustomers, BTN.aStats],
    [BTN.aSettings, BTN.aExit],
  ]).resize();
}

const FILTERS: { code: string; label: string }[] = [
  { code: ORDER_FILTER_ALL, label: TA.filterAll },
  { code: 'P', label: STATUS_LABEL.PENDING.split(' ')[0] },
  { code: 'C', label: STATUS_LABEL.CONFIRMED.split(' ')[0] },
  { code: 'T', label: STATUS_LABEL.CONTACTED.split(' ')[0] },
  { code: 'S', label: STATUS_LABEL.SHIPPING.split(' ')[0] },
  { code: 'D', label: STATUS_LABEL.DELIVERED.split(' ')[0] },
  { code: 'X', label: STATUS_LABEL.CANCELLED.split(' ')[0] },
];

export function adminOrdersKeyboard(page: Page<Order>, filter: string, currency: CurrencyConfig): InlineKeyboardMarkup {
  return inline([
    FILTERS.map((f) => btn(f.code === filter ? `· ${f.label} ·` : f.label, CB.aOrders(f.code, 0))),
    ...page.items.map((o) => [btn(orderListLabel(o, currency), CB.aOrder(o.id))]),
    paginationRow(page, (p) => CB.aOrders(filter, p)),
  ]);
}

export function adminOrderKeyboard(order: OrderDetails, withBack = true): InlineKeyboardMarkup {
  const actions = nextStatuses(order.status).map((s) => btn(STATUS_ACTION[s], CB.aOrderStatus(order.id, s)));
  const rows: Row[] = [];
  for (let i = 0; i < actions.length; i += 2) rows.push(actions.slice(i, i + 2));
  // The customer is reachable via the tg://user link inside the message text (a tg:// URL *button*
  // is rejected by Telegram for users with strict privacy settings, which would drop the message).
  if (withBack) rows.push([btn(BTN.back, CB.aOrders(ORDER_FILTER_ALL, 0)), btn('🔄', CB.aOrder(order.id))]);
  else rows.push([btn('📄 Batafsil', CB.aOrder(order.id))]);
  return inline(rows);
}

export function adminProductsKeyboard(
  page: Page<ProductWithVariants>,
  currency: CurrencyConfig,
  categoryId?: string,
): InlineKeyboardMarkup {
  return inline([
    [btn(TA.addProduct, CB.aProductNew)],
    ...page.items.map((p) => [btn(`${p.isActive ? '' : '🔴 '}${productButtonLabel(p, currency)}`, CB.aProduct(p.id))]),
    paginationRow(page, (n) => (categoryId ? CB.aProductsByCategory(categoryId, n) : CB.aProducts(n))),
    categoryId ? [btn(BTN.back, CB.aCategory(categoryId))] : [],
  ]);
}

export function adminProductKeyboard(p: ProductWithVariants, currency: CurrencyConfig): InlineKeyboardMarkup {
  return inline([
    [btn('✏️ Nomi', CB.aProductEdit('n', p.id)), btn('✏️ Brend', CB.aProductEdit('b', p.id))],
    [btn('✏️ Tavsif', CB.aProductEdit('d', p.id)), btn('🖼 Rasm', CB.aProductEdit('f', p.id))],
    [btn('📂 Kategoriya', CB.aProductEdit('c', p.id)), btn('➕ Hajm qo‘shish', CB.aVariantAdd(p.id))],
    ...p.variants.map((v) => [
      btn(`💧 ${v.sizeMl} ml · ${formatMoney(v.price, currency)} · ${v.stock} ta${v.isActive ? '' : ' 🔴'}`, CB.aVariant(v.id)),
    ]),
    [
      btn(p.isActive ? '🚫 Faolsizlantirish' : '✅ Faollashtirish', CB.aProductToggle(p.id)),
      btn('🗑 O‘chirish', CB.aProductDelete(p.id)),
    ],
    [btn(BTN.back, CB.aProductsBack)],
  ]);
}

export function adminVariantKeyboard(variantId: string, productId: string, isActive: boolean): InlineKeyboardMarkup {
  return inline([
    [btn('💰 Narx', CB.aVariantPrice(variantId)), btn('📦 Zaxira', CB.aVariantStock(variantId))],
    [btn(isActive ? '🚫 Faolsizlantirish' : '✅ Faollashtirish', CB.aVariantToggle(variantId)), btn('🗑 O‘chirish', CB.aVariantDelete(variantId))],
    [btn(BTN.back, CB.aProduct(productId))],
  ]);
}

export function confirmDeleteKeyboard(productId: string): InlineKeyboardMarkup {
  return inline([[btn(BTN.yes, CB.aProductDeleteYes(productId)), btn(BTN.no, CB.aProduct(productId))]]);
}

export function categoryPickerKeyboard(categories: Category[]): InlineKeyboardMarkup {
  const rows: Row[] = [];
  for (let i = 0; i < categories.length; i += 2) {
    rows.push(categories.slice(i, i + 2).map((c) => btn(c.name, CB.aFlowPickCategory(c.id))));
  }
  rows.push([btn(BTN.cancel, CB.aFlowCancel)]);
  return inline(rows);
}

export function flowSkipKeyboard(): InlineKeyboardMarkup {
  return inline([[btn(BTN.skip, CB.aFlowSkip)], [btn(BTN.cancel, CB.aFlowCancel)]]);
}

export function flowSaveKeyboard(): InlineKeyboardMarkup {
  return inline([[btn(TA.saveProduct, CB.aFlowSave), btn(BTN.cancel, CB.aFlowCancel)]]);
}

export function flowCancelKeyboard(): InlineKeyboardMarkup {
  return inline([[btn(BTN.cancel, CB.aFlowCancel)]]);
}

export function adminCategoriesKeyboard(categories: CategoryWithCount[]): InlineKeyboardMarkup {
  return inline([
    [btn(TA.addCategory, CB.aCategoryNew)],
    ...categories.map((c) => [btn(`${c.isActive ? '' : '🔴 '}${c.name} (${c.productCount})`, CB.aCategory(c.id))]),
  ]);
}

export function adminCategoryKeyboard(c: CategoryWithCount): InlineKeyboardMarkup {
  return inline([
    [btn('🛍 Mahsulotlari', CB.aProductsByCategory(c.id, 0))],
    [btn('✏️ Nomini o‘zgartirish', CB.aCategoryRename(c.id))],
    [btn(c.isActive ? '🚫 Faolsizlantirish' : '✅ Faollashtirish', CB.aCategoryToggle(c.id))],
    [btn(BTN.back, CB.aCategories)],
  ]);
}

export function adminCustomersKeyboard(page: Page<User>): InlineKeyboardMarkup {
  return inline([
    ...page.items.map((u) => {
      const name = u.fullName ?? ([u.firstName, u.lastName].filter(Boolean).join(' ') || `ID ${u.telegramId}`);
      return [btn(`${u.isBlocked ? '🚫 ' : ''}${name}${u.phone ? ` · ${u.phone}` : ''}`, CB.aCustomer(u.id))];
    }),
    paginationRow(page, (p) => CB.aCustomers(p)),
  ]);
}

export function adminCustomerKeyboard(): InlineKeyboardMarkup {
  return inline([[btn(BTN.back, CB.aCustomers(0))]]);
}

export function statsKeyboard(): InlineKeyboardMarkup {
  return inline([[btn('🔄 Yangilash', CB.aStats)]]);
}

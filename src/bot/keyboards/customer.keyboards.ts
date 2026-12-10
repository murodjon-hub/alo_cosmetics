import { Order } from '@prisma/client';
import { Markup } from 'telegraf';
import type { InlineKeyboardMarkup } from 'telegraf/types';
import { formatMoney } from '../../common/utils/money';
import { Page } from '../../common/utils/pagination';
import { CurrencyConfig } from '../../config/app-config.service';
import { CartView } from '../../modules/cart/cart.service';
import { CategoryWithCount } from '../../modules/categories/categories.service';
import { ProductWithVariants } from '../../modules/products/products.service';
import { CB } from '../callbacks';
import { BTN } from '../i18n/uz';
import { orderListLabel } from '../views/order.view';
import { productButtonLabel } from '../views/product.view';
import { btn, inline, paginationRow, Row } from './common.keyboards';

export function customerMainMenu(isAdmin: boolean) {
  const rows: string[][] = [[BTN.products, BTN.search], [BTN.cart, BTN.myOrders], [BTN.contact]];
  if (isAdmin) rows.push([BTN.adminPanel]);
  return Markup.keyboard(rows).resize();
}

export function categoriesKeyboard(categories: CategoryWithCount[]): InlineKeyboardMarkup {
  const rows: Row[] = [];
  for (let i = 0; i < categories.length; i += 2) {
    rows.push(categories.slice(i, i + 2).map((c) => btn(`${c.name} (${c.productCount})`, CB.categoryPage(c.id, 0))));
  }
  rows.push([btn(BTN.cart, CB.cart)]);
  return inline(rows);
}

export function productListKeyboard(
  page: Page<ProductWithVariants>,
  currency: CurrencyConfig,
  pageData: (page: number) => string,
  backData: string = CB.categories,
): InlineKeyboardMarkup {
  return inline([
    ...page.items.map((p) => [btn(productButtonLabel(p, currency), CB.product(p.id))]),
    paginationRow(page, pageData),
    [btn(BTN.back, backData), btn(BTN.cart, CB.cart)],
  ]);
}

export function productKeyboard(product: ProductWithVariants, currency: CurrencyConfig): InlineKeyboardMarkup {
  const sizeRows = product.variants
    .filter((v) => v.stock > 0)
    .map((v) => [btn(`${BTN.addToCart}: ${v.sizeMl} ml — ${formatMoney(v.price, currency)}`, CB.addVariant(v.id))]);
  return inline([...sizeRows, [btn(BTN.back, CB.productBack), btn(BTN.cart, CB.cart)]]);
}

export function cartKeyboard(cart: CartView): InlineKeyboardMarkup {
  if (cart.lines.length === 0) return inline([[btn(BTN.continueShopping, CB.categories)]]);
  const rows: Row[] = cart.lines.flatMap((l, i) => [
    [
      btn(`➖`, CB.cartDec(l.itemId)),
      btn(`${i + 1}. ${l.sizeMl}ml × ${l.quantity}`, CB.noop),
      btn(`➕`, CB.cartInc(l.itemId)),
      btn(`🗑`, CB.cartDel(l.itemId)),
    ],
  ]);
  rows.push([btn(BTN.clearCart, CB.cartClear)]);
  rows.push([btn(BTN.continueShopping, CB.categories)]);
  if (!cart.hasUnavailable) rows.push([btn(BTN.checkout, CB.checkout)]);
  return inline(rows);
}

export function checkoutConfirmKeyboard(): InlineKeyboardMarkup {
  return inline([[btn(BTN.confirm, CB.checkoutConfirm), btn(BTN.cancel, CB.checkoutCancel)]]);
}

export function myOrdersKeyboard(page: Page<Order>, currency: CurrencyConfig): InlineKeyboardMarkup {
  return inline([
    ...page.items.map((o) => [btn(orderListLabel(o, currency), CB.myOrder(o.id))]),
    paginationRow(page, (p) => CB.myOrders(p)),
  ]);
}

export function myOrderKeyboard(): InlineKeyboardMarkup {
  return inline([[btn(BTN.back, CB.myOrders(0))]]);
}

export function contactKeyboard(username?: string): InlineKeyboardMarkup | undefined {
  if (!username) return undefined;
  return { inline_keyboard: [[Markup.button.url('💬 Telegramda yozish', `https://t.me/${username}`)]] };
}

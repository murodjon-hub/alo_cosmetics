import { ProductVariant } from '@prisma/client';
import { escapeHtml, escapeHtmlFit, truncate } from '../../common/utils/html';
import { formatMoney } from '../../common/utils/money';
import { CurrencyConfig } from '../../config/app-config.service';
import { ProductWithVariants } from '../../modules/products/products.service';
import { T } from '../i18n/uz';
import { TA } from '../i18n/uz-admin';

/** Telegram limits: photo captions 1024 chars, text messages 4096 chars. */
export const CAPTION_LIMIT = 1024;
const LOW_STOCK = 5;

export function stockLabel(stock: number): string {
  if (stock <= 0) return T.stockOut;
  if (stock <= LOW_STOCK) return T.stockLow(stock);
  return T.stockOk;
}

export function minPrice(variants: ProductVariant[]): number | null {
  const prices = variants.filter((v) => v.isActive).map((v) => v.price);
  return prices.length ? Math.min(...prices) : null;
}

/** Inline button label in product lists, e.g. "Dior — Sauvage · 85 000 ₩ dan". */
export function productButtonLabel(p: ProductWithVariants, currency: CurrencyConfig): string {
  const price = minPrice(p.variants);
  const inStock = p.variants.some((v) => v.isActive && v.stock > 0);
  const base = truncate(`${p.brand} — ${p.name}`, 40);
  const suffix = price === null ? '' : ` · ${formatMoney(price, currency)}${p.variants.length > 1 ? ' dan' : ''}`;
  return `${inStock ? '' : '⛔ '}${base}${suffix}`;
}

/** Customer product card (HTML). Description is shortened so the whole card fits a caption. */
export function productCard(p: ProductWithVariants, currency: CurrencyConfig): string {
  const header = [`<b>${escapeHtml(p.brand)}</b>`, `🌸 <b>${escapeHtml(p.name)}</b>`, `📂 ${escapeHtml(p.category.name)}`];
  const sizes = p.variants.length
    ? [T.sizes, ...p.variants.map((v) => `• ${v.sizeMl} ml — <b>${formatMoney(v.price, currency)}</b> · ${stockLabel(v.stock)}`)]
    : [T.noSizes];
  const fixed = [...header, '', '', ...sizes].join('\n');
  // Telegram counts caption length after entity parsing, so the raw HTML length is a safe upper bound.
  const room = CAPTION_LIMIT - fixed.length - 2;
  const description = p.description && room > 20 ? escapeHtmlFit(p.description, room) : '';
  return [...header, '', ...(description ? [description, ''] : []), ...sizes].join('\n');
}

/** Admin product card with all variants, statuses and stock numbers. */
export function adminProductCard(p: ProductWithVariants, currency: CurrencyConfig): string {
  const lines = [
    `${p.isActive ? TA.active : TA.inactive}`,
    `<b>${escapeHtml(p.brand)}</b> — <b>${escapeHtml(p.name)}</b>`,
    `📂 ${escapeHtml(p.category.name)}${p.category.isActive ? '' : ' (faol emas)'}`,
    p.photoFileId ? '🖼 Rasm: bor' : `🖼 ${TA.noPhoto}`,
    '',
    escapeHtmlFit(p.description || '—', 300),
    '',
    T.sizes,
    ...(p.variants.length
      ? p.variants.map(
          (v) =>
            `• ${v.sizeMl} ml — ${formatMoney(v.price, currency)} · zaxira: <b>${v.stock}</b>${v.isActive ? '' : ' · 🔴 faol emas'}`,
        )
      : [T.noSizes]),
  ];
  return lines.join('\n');
}

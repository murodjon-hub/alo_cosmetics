import { createHash } from 'node:crypto';
import { Order } from '@prisma/client';
import { CartView } from '../modules/cart/cart.service';
import { CategoryWithCount } from '../modules/categories/categories.service';
import { formatOrderNumber } from '../modules/orders/order-status';
import { OrderDetails } from '../modules/orders/orders.service';
import { ProductWithVariants } from '../modules/products/products.service';

/** Explicit JSON shapes for the Mini App (no BigInt, no internal fields). */

/**
 * Photo URL with a version tag derived from the Telegram file_id: a new upload gives a new URL,
 * so phones that cached the old image (Cache-Control: max-age) fetch the new one.
 */
export const photoUrl = (productId: string, photoFileId: string): string =>
  `/api/products/${productId}/photo?v=${createHash('sha1').update(photoFileId).digest('hex').slice(0, 10)}`;

export function serializeCategory(c: CategoryWithCount) {
  return { id: c.id, name: c.name, productCount: c.productCount };
}

export function serializeProduct(p: ProductWithVariants, maxPerItem: number) {
  const variants = p.variants
    .filter((v) => v.isActive)
    .map((v) => ({ id: v.id, sizeMl: v.sizeMl, price: v.price, available: Math.max(0, Math.min(v.stock, maxPerItem)) }));
  const prices = variants.map((v) => v.price);
  return {
    id: p.id,
    name: p.name,
    brand: p.brand,
    description: p.description,
    category: { id: p.category.id, name: p.category.name },
    categoryIds: [p.category.id, ...(p.extraCategoryIds ?? [])],
    photoUrl: p.photoFileId ? photoUrl(p.id, p.photoFileId) : null,
    minPrice: prices.length ? Math.min(...prices) : null,
    inStock: variants.some((v) => v.available > 0),
    variants,
  };
}

export function serializeCart(cart: CartView) {
  return {
    total: cart.total,
    itemCount: cart.itemCount,
    hasUnavailable: cart.hasUnavailable,
    lines: cart.lines.map((l) => ({
      itemId: l.itemId,
      variantId: l.variantId,
      productId: l.productId,
      photoUrl: l.photoFileId ? photoUrl(l.productId, l.photoFileId) : null,
      name: l.productName,
      brand: l.brand,
      sizeMl: l.sizeMl,
      unitPrice: l.unitPrice,
      quantity: l.quantity,
      lineTotal: l.lineTotal,
      available: l.available,
      stock: l.stock,
    })),
  };
}

export function serializeOrderSummary(o: Order) {
  return {
    id: o.id,
    number: formatOrderNumber(o.orderNumber),
    status: o.status,
    totalAmount: o.totalAmount,
    currency: o.currency,
    createdAt: o.createdAt.toISOString(),
  };
}

export function serializeOrder(o: OrderDetails) {
  return {
    ...serializeOrderSummary(o),
    paymentMethod: o.paymentMethod,
    customerName: o.customerName,
    phone: o.phone,
    address: o.address,
    note: o.note,
    cancelReason: o.cancelReason,
    items: o.items.map((i) => ({
      name: i.productName,
      brand: i.brand,
      sizeMl: i.sizeMl,
      unitPrice: i.unitPrice,
      quantity: i.quantity,
      lineTotal: i.lineTotal,
    })),
    history: o.statusHistory.map((h) => ({ status: h.toStatus, at: h.createdAt.toISOString() })),
  };
}

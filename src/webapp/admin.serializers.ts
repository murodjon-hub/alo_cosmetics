import { Order, User } from '@prisma/client';
import { CategoryWithCount } from '../modules/categories/categories.service';
import { nextStatuses } from '../modules/orders/order-status';
import { OrderDetails } from '../modules/orders/orders.service';
import { ProductWithVariants } from '../modules/products/products.service';
import { serializeOrderSummary } from './webapp.serializers';

/** JSON shapes for the admin page (no BigInt; includes inactive items and stock). */

export function serializeAdminCategory(c: CategoryWithCount) {
  return { id: c.id, name: c.name, isActive: c.isActive, productCount: c.productCount };
}

export function serializeAdminProduct(p: ProductWithVariants) {
  return {
    id: p.id,
    name: p.name,
    brand: p.brand,
    description: p.description,
    isActive: p.isActive,
    category: { id: p.category.id, name: p.category.name },
    extraCategoryIds: p.extraCategoryIds ?? [],
    hasPhoto: Boolean(p.photoFileId),
    updatedAt: p.updatedAt.toISOString(),
    variants: p.variants.map((v) => ({ id: v.id, sizeMl: v.sizeMl, price: v.price, stock: v.stock, isActive: v.isActive })),
  };
}

export function serializeAdminOrderSummary(o: Order) {
  return { ...serializeOrderSummary(o), customerName: o.customerName, phone: o.phone };
}

export function serializeAdminOrder(o: OrderDetails) {
  return {
    ...serializeAdminOrderSummary(o),
    paymentMethod: o.paymentMethod,
    address: o.address,
    note: o.note,
    cancelReason: o.cancelReason,
    customer: {
      telegramId: o.user.telegramId.toString(),
      username: o.user.username,
      firstName: o.user.firstName,
    },
    items: o.items.map((i) => ({
      name: i.productName,
      brand: i.brand,
      sizeMl: i.sizeMl,
      unitPrice: i.unitPrice,
      quantity: i.quantity,
      lineTotal: i.lineTotal,
    })),
    history: o.statusHistory.map((h) => ({ status: h.toStatus, at: h.createdAt.toISOString(), reason: h.reason })),
    nextStatuses: [...nextStatuses(o.status)],
  };
}

export function serializeCustomer(u: User) {
  return {
    id: u.id,
    telegramId: u.telegramId.toString(),
    username: u.username,
    firstName: u.firstName,
    lastName: u.lastName,
    fullName: u.fullName,
    phone: u.phone,
    isBlocked: u.isBlocked,
    createdAt: u.createdAt.toISOString(),
  };
}

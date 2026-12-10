import { OrderStatus } from '@prisma/client';

/**
 * Order lifecycle:
 *   PENDING → CONFIRMED → CONTACTED → SHIPPING → DELIVERED
 *   PENDING / CONFIRMED → CANCELLED
 */
export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  PENDING: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
  CONFIRMED: [OrderStatus.CONTACTED, OrderStatus.CANCELLED],
  CONTACTED: [OrderStatus.SHIPPING],
  SHIPPING: [OrderStatus.DELIVERED],
  DELIVERED: [],
  CANCELLED: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function nextStatuses(from: OrderStatus): readonly OrderStatus[] {
  return ORDER_TRANSITIONS[from];
}

export function isFinalStatus(status: OrderStatus): boolean {
  return ORDER_TRANSITIONS[status].length === 0;
}

/** Statuses during which the order still holds reserved stock. */
export function holdsStock(status: OrderStatus): boolean {
  return status !== OrderStatus.CANCELLED;
}

/** Display number like "PF-000042". */
export function formatOrderNumber(orderNumber: number): string {
  return `PF-${orderNumber.toString().padStart(6, '0')}`;
}

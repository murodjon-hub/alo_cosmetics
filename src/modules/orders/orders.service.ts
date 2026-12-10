import { Injectable, Logger } from '@nestjs/common';
import { Order, OrderItem, OrderStatus, OrderStatusHistory, Prisma, User } from '@prisma/client';
import { IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { Actor, AdminPolicy } from '../../common/guards/admin-policy.service';
import { DomainError } from '../../common/errors/domain-error';
import { cleanText } from '../../common/utils/html';
import { buildPage, normalizePage, Page } from '../../common/utils/pagination';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { normalizePhone, validateInput } from '../../common/utils/validate';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../database/prisma.service';
import { isVariantPurchasable, toCartView } from '../cart/cart.service';
import { OrderEvents } from './order-events';
import { canTransition } from './order-status';

export class CheckoutDto {
  @IsString()
  @Length(2, 128)
  customerName: string;

  @IsString()
  @Matches(/^\+?\d{7,15}$/)
  phone: string;

  @IsString()
  @Length(5, 500)
  address: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export type OrderDetails = Order & {
  items: OrderItem[];
  user: User;
  statusHistory: OrderStatusHistory[];
};

export interface CheckoutResult {
  order: OrderDetails;
  /** false when the idempotency key matched an order that already existed (double submit). */
  created: boolean;
}

export interface StatusChangeResult {
  order: OrderDetails;
  from: OrderStatus;
  to: OrderStatus;
}

const DETAILS_INCLUDE = {
  items: { orderBy: { productName: 'asc' } },
  user: true,
  statusHistory: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.OrderInclude;

const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,64}$/;

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly adminPolicy: AdminPolicy,
    private readonly config: AppConfigService,
    private readonly events: OrderEvents,
  ) {}

  /**
   * Turn the user's cart into an order in ONE transaction:
   *  - every line's stock is reserved with a conditional atomic UPDATE (stock >= qty), so
   *    concurrent checkouts can never oversell;
   *  - item name/size/price snapshots are stored on OrderItem;
   *  - the cart is cleared and the initial status-history row is written.
   * The idempotency key (unique in DB) turns repeated submits into a no-op that returns the
   * original order. `expectedTotal` (shown to the customer in the summary) guards against the
   * cart or prices changing between summary and confirmation.
   */
  async checkout(
    userId: string,
    input: CheckoutDto,
    idempotencyKey: string,
    expectedTotal?: number,
  ): Promise<CheckoutResult> {
    if (!IDEMPOTENCY_KEY.test(idempotencyKey)) throw new DomainError('VALIDATION', { field: 'idempotencyKey' });
    const phone = normalizePhone(input.phone ?? '');
    const dto = validateInput(CheckoutDto, {
      customerName: cleanText(input.customerName ?? ''),
      phone: phone ?? '',
      address: cleanText(input.address ?? ''),
      note: input.note ? cleanText(input.note) || undefined : undefined,
    });

    const previous = await this.findByIdempotencyKey(userId, idempotencyKey);
    if (previous) return { order: previous, created: false };

    let order: OrderDetails;
    try {
      order = await this.prisma.$transaction(
        async (tx) => {
          const items = await tx.cartItem.findMany({
            where: { userId },
            include: { variant: { include: { product: { include: { category: true } } } } },
            orderBy: { variantId: 'asc' }, // consistent lock order prevents deadlocks
          });
          if (items.length === 0) throw new DomainError('CART_EMPTY');

          for (const item of items) {
            if (!isVariantPurchasable(item.variant)) {
              throw new DomainError('PRODUCT_UNAVAILABLE', { name: item.variant.product.name });
            }
          }
          const cart = toCartView(items);
          if (expectedTotal !== undefined && cart.total !== expectedTotal) throw new DomainError('CART_CHANGED');

          for (const line of cart.lines) {
            const reserved = await tx.productVariant.updateMany({
              where: { id: line.variantId, isActive: true, stock: { gte: line.quantity } },
              data: { stock: { decrement: line.quantity } },
            });
            if (reserved.count !== 1) {
              const fresh = await tx.productVariant.findUnique({ where: { id: line.variantId } });
              throw new DomainError('OUT_OF_STOCK', {
                name: line.productName,
                size: line.sizeMl,
                available: fresh?.stock ?? 0,
              });
            }
          }

          const created = await tx.order.create({
            data: {
              userId,
              currency: this.config.currency.code,
              totalAmount: cart.total,
              customerName: dto.customerName,
              phone: dto.phone,
              address: dto.address,
              note: dto.note ?? null,
              idempotencyKey,
              items: {
                create: cart.lines.map((l) => ({
                  variantId: l.variantId,
                  productName: l.productName,
                  brand: l.brand,
                  sizeMl: l.sizeMl,
                  unitPrice: l.unitPrice,
                  quantity: l.quantity,
                  lineTotal: l.lineTotal,
                })),
              },
              statusHistory: {
                create: { fromStatus: null, toStatus: OrderStatus.PENDING, changedById: userId },
              },
            },
            include: DETAILS_INCLUDE,
          });

          await tx.cartItem.deleteMany({ where: { userId } });
          await tx.user.update({ where: { id: userId }, data: { fullName: dto.customerName, phone: dto.phone } });
          return created;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15_000, maxWait: 10_000 },
      );
    } catch (e) {
      // A concurrent submit with the same key won the race: return that order instead.
      if (isUniqueViolation(e, 'idempotencyKey')) {
        const existing = await this.findByIdempotencyKey(userId, idempotencyKey);
        if (existing) return { order: existing, created: false };
      }
      throw e;
    }

    this.logger.log({ orderNumber: order.orderNumber }, 'Order created');
    await this.events.emitCreated({ order });
    return { order, created: true };
  }

  private async findByIdempotencyKey(userId: string, key: string): Promise<OrderDetails | null> {
    const order = await this.prisma.order.findUnique({ where: { idempotencyKey: key }, include: DETAILS_INCLUDE });
    if (!order) return null;
    if (order.userId !== userId) throw new DomainError('DUPLICATE');
    return order;
  }

  // ----------------------------- customer -----------------------------

  async listForUser(userId: string, page: number, pageSize: number): Promise<Page<Order>> {
    const p = normalizePage(page);
    const where = { userId };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip: p * pageSize, take: pageSize }),
      this.prisma.order.count({ where }),
    ]);
    return buildPage(items, total, p, pageSize);
  }

  /** Data isolation: a customer can only read orders whose userId is their own. */
  async getForUser(userId: string, orderId: string): Promise<OrderDetails> {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, userId }, include: DETAILS_INCLUDE });
    if (!order) throw new DomainError('NOT_FOUND');
    return order;
  }

  // ----------------------------- admin -----------------------------

  async adminList(
    actor: Actor,
    filter: { status?: OrderStatus },
    page: number,
    pageSize: number,
  ): Promise<Page<Order>> {
    this.adminPolicy.assertAdmin(actor);
    const p = normalizePage(page);
    const where: Prisma.OrderWhereInput = filter.status ? { status: filter.status } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip: p * pageSize, take: pageSize }),
      this.prisma.order.count({ where }),
    ]);
    return buildPage(items, total, p, pageSize);
  }

  async adminGet(actor: Actor, orderId: string): Promise<OrderDetails> {
    this.adminPolicy.assertAdmin(actor);
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: DETAILS_INCLUDE });
    if (!order) throw new DomainError('NOT_FOUND');
    return order;
  }

  /**
   * Admin-only status change with transition validation, optimistic concurrency
   * (UPDATE ... WHERE status = <expected>), history, and exactly-once stock release on cancel.
   */
  async changeStatus(actor: Actor, orderId: string, to: OrderStatus, reason?: string): Promise<StatusChangeResult> {
    this.adminPolicy.assertAdmin(actor);
    const cleanReason = reason ? cleanText(reason).slice(0, 500) : undefined;
    if (to === OrderStatus.CANCELLED && (!cleanReason || cleanReason.length < 3)) {
      throw new DomainError('VALIDATION', { field: 'reason' });
    }

    const result = await this.prisma.$transaction(
      async (tx) => {
        const current = await tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
        if (!current) throw new DomainError('NOT_FOUND');
        const from = current.status;
        if (!canTransition(from, to)) throw new DomainError('INVALID_STATUS_TRANSITION', { from, to });

        const updated = await tx.order.updateMany({
          where: { id: orderId, status: from },
          data: { status: to, ...(to === OrderStatus.CANCELLED ? { cancelReason: cleanReason } : {}) },
        });
        if (updated.count !== 1) throw new DomainError('CONCURRENT_MODIFICATION');

        if (to === OrderStatus.CANCELLED) {
          // Flip the flag first: only the transaction that flips it restores stock (no double restore).
          const release = await tx.order.updateMany({
            where: { id: orderId, stockReleased: false },
            data: { stockReleased: true },
          });
          if (release.count === 1) {
            for (const item of [...current.items].sort((a, b) => (a.variantId ?? '').localeCompare(b.variantId ?? ''))) {
              if (!item.variantId) continue;
              await tx.productVariant.updateMany({
                where: { id: item.variantId },
                data: { stock: { increment: item.quantity } },
              });
            }
          }
        }

        await tx.orderStatusHistory.create({
          data: {
            orderId,
            fromStatus: from,
            toStatus: to,
            changedById: actor.userId,
            reason: to === OrderStatus.CANCELLED ? cleanReason : null,
          },
        });
        const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: DETAILS_INCLUDE });
        return { order, from, to };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15_000, maxWait: 10_000 },
    );

    this.logger.log({ orderNumber: result.order.orderNumber, from: result.from, to }, 'Order status changed');
    await this.events.emitStatusChanged({ ...result, changedByUserId: actor.userId });
    return result;
  }
}

import { OrderStatus } from '@prisma/client';
import { OrderCreatedEvent, OrderStatusChangedEvent } from '../../src/modules/orders/order-events';
import {
  CHECKOUT,
  createHarness,
  describeDb,
  Harness,
  newAdmin,
  newCustomer,
  newKey,
  newProduct,
  resetDb,
  stockOf,
} from './harness';

describeDb('Checkout and order lifecycle (PostgreSQL)', () => {
  let h: Harness;
  const created: OrderCreatedEvent[] = [];
  const changed: OrderStatusChangedEvent[] = [];

  beforeAll(async () => {
    h = await createHarness();
    h.events.onCreated((e) => void created.push(e));
    h.events.onStatusChanged((e) => void changed.push(e));
  });
  afterAll(async () => {
    await h.prisma.$disconnect();
  });
  beforeEach(async () => {
    await resetDb(h.prisma);
    created.length = 0;
    changed.length = 0;
  });

  async function setup(stock = 5) {
    const admin = await newAdmin(h);
    const customer = await newCustomer(h);
    const { bySize } = await newProduct(h, admin.actor, [
      { sizeMl: 30, price: 85000, stock },
      { sizeMl: 100, price: 180000, stock },
    ]);
    return { admin, customer, bySize };
  }

  describe('checkout', () => {
    it('creates the order atomically: snapshots, stock reservation, cart cleared, history, event', async () => {
      const { customer, bySize } = await setup(5);
      await h.cart.add(customer.id, bySize[30], 2);
      await h.cart.add(customer.id, bySize[100], 1);

      const { order, created: isNew } = await h.orders.checkout(customer.id, CHECKOUT, newKey(), 2 * 85000 + 180000);

      expect(isNew).toBe(true);
      expect(order.status).toBe(OrderStatus.PENDING);
      expect(order.paymentMethod).toBe('CASH');
      expect(order.currency).toBe('KRW');
      expect(order.totalAmount).toBe(350000);
      expect(order.phone).toBe('+821012345678');
      expect(order.orderNumber).toBeGreaterThan(0);
      expect(order.items.map((i) => [i.productName, i.sizeMl, i.unitPrice, i.quantity, i.lineTotal])).toEqual(
        expect.arrayContaining([
          ['Sauvage', 30, 85000, 2, 170000],
          ['Sauvage', 100, 180000, 1, 180000],
        ]),
      );
      expect(order.statusHistory).toHaveLength(1);
      expect(order.statusHistory[0]).toMatchObject({ fromStatus: null, toStatus: 'PENDING', changedById: customer.id });

      expect(await stockOf(h, bySize[30])).toBe(3);
      expect(await stockOf(h, bySize[100])).toBe(4);
      expect((await h.cart.getCart(customer.id)).lines).toHaveLength(0);
      expect(created).toHaveLength(1);

      const user = await h.prisma.user.findUniqueOrThrow({ where: { id: customer.id } });
      expect([user.fullName, user.phone]).toEqual(['Ali Valiyev', '+821012345678']);
    });

    it('keeps order snapshots when the product is later renamed or repriced', async () => {
      const { admin, customer, bySize } = await setup(5);
      await h.cart.add(customer.id, bySize[30], 1);
      const { order } = await h.orders.checkout(customer.id, CHECKOUT, newKey());
      const product = (await h.prisma.productVariant.findUniqueOrThrow({ where: { id: bySize[30] } })).productId;
      await h.products.update(admin.actor, product, { name: 'Renamed' });
      await h.products.updateVariant(admin.actor, bySize[30], { price: 1 });
      const again = await h.orders.getForUser(customer.id, order.id);
      expect([again.items[0].productName, again.items[0].unitPrice]).toEqual(['Sauvage', 85000]);
    });

    it('rejects an empty cart and invalid contact details', async () => {
      const { customer, bySize } = await setup();
      await expect(h.orders.checkout(customer.id, CHECKOUT, newKey())).rejects.toMatchObject({ code: 'CART_EMPTY' });
      await h.cart.add(customer.id, bySize[30], 1);
      await expect(h.orders.checkout(customer.id, { ...CHECKOUT, phone: 'abc' }, newKey())).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      await expect(h.orders.checkout(customer.id, { ...CHECKOUT, address: 'x' }, newKey())).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      expect(await h.prisma.order.count()).toBe(0);
    });

    it('refuses when the cart total changed after the summary was shown', async () => {
      const { admin, customer, bySize } = await setup();
      await h.cart.add(customer.id, bySize[30], 1);
      const shownTotal = 85000;
      await h.products.updateVariant(admin.actor, bySize[30], { price: 99000 });
      await expect(h.orders.checkout(customer.id, CHECKOUT, newKey(), shownTotal)).rejects.toMatchObject({
        code: 'CART_CHANGED',
      });
      expect(await stockOf(h, bySize[30])).toBe(5); // rolled back
    });

    it('rolls back everything when one line is out of stock', async () => {
      const { admin, customer, bySize } = await setup(5);
      await h.cart.add(customer.id, bySize[30], 2);
      await h.cart.add(customer.id, bySize[100], 3);
      await h.products.updateVariant(admin.actor, bySize[100], { stock: 1 });
      await expect(h.orders.checkout(customer.id, CHECKOUT, newKey())).rejects.toMatchObject({
        code: 'OUT_OF_STOCK',
        params: expect.objectContaining({ size: 100, available: 1 }),
      });
      expect(await stockOf(h, bySize[30])).toBe(5);
      expect(await h.prisma.order.count()).toBe(0);
      expect((await h.cart.getCart(customer.id)).lines).toHaveLength(2);
    });
  });

  describe('duplicate order prevention', () => {
    it('returns the same order when the same confirmation is submitted twice', async () => {
      const { customer, bySize } = await setup(5);
      await h.cart.add(customer.id, bySize[30], 1);
      const key = newKey();
      const first = await h.orders.checkout(customer.id, CHECKOUT, key);
      const second = await h.orders.checkout(customer.id, CHECKOUT, key);
      expect(second.created).toBe(false);
      expect(second.order.id).toBe(first.order.id);
      expect(await h.prisma.order.count()).toBe(1);
      expect(await stockOf(h, bySize[30])).toBe(4);
      expect(created).toHaveLength(1); // admins notified once
    });

    it('creates exactly one order under concurrent double clicks', async () => {
      const { customer, bySize } = await setup(5);
      await h.cart.add(customer.id, bySize[30], 2);
      const key = newKey();
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () => h.orders.checkout(customer.id, CHECKOUT, key)),
      );
      const fulfilled = results.filter((r) => r.status === 'fulfilled').map((r) => (r as PromiseFulfilledResult<any>).value);
      const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      // Losers either get the existing order back or find the cart already emptied.
      for (const r of rejected) expect(r.reason).toMatchObject({ code: 'CART_EMPTY' });
      expect(fulfilled.filter((r) => r.created)).toHaveLength(1);
      expect(new Set(fulfilled.map((r) => r.order.id)).size).toBe(1);
      expect(await h.prisma.order.count()).toBe(1);
      expect(await stockOf(h, bySize[30])).toBe(3);
    });

    it('does not let a user reuse another user’s idempotency key', async () => {
      const { customer, bySize } = await setup(5);
      const other = await newCustomer(h, 'Other');
      await h.cart.add(customer.id, bySize[30], 1);
      await h.cart.add(other.id, bySize[30], 1);
      const key = newKey();
      await h.orders.checkout(customer.id, CHECKOUT, key);
      await expect(h.orders.checkout(other.id, CHECKOUT, key)).rejects.toMatchObject({ code: 'DUPLICATE' });
    });
  });

  describe('concurrent stock updates', () => {
    it('never oversells when many customers buy the last units at once', async () => {
      const { bySize } = await setup(3);
      const customers = await Promise.all(Array.from({ length: 10 }, (_, i) => newCustomer(h, `C${i}`)));
      for (const c of customers) await h.cart.add(c.id, bySize[30], 1);

      const results = await Promise.allSettled(customers.map((c) => h.orders.checkout(c.id, CHECKOUT, newKey())));

      const ok = results.filter((r) => r.status === 'fulfilled');
      const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      expect(ok).toHaveLength(3);
      expect(failed).toHaveLength(7);
      for (const f of failed) expect(f.reason).toMatchObject({ code: 'OUT_OF_STOCK' });
      expect(await stockOf(h, bySize[30])).toBe(0);
      const sold = await h.prisma.orderItem.aggregate({ _sum: { quantity: true } });
      expect(sold._sum.quantity).toBe(3);
    });

    it('the database refuses negative stock even outside the service', async () => {
      const { bySize } = await setup(1);
      await expect(
        h.prisma.productVariant.update({ where: { id: bySize[30] }, data: { stock: { decrement: 2 } } }),
      ).rejects.toThrow();
    });
  });

  describe('status transitions', () => {
    async function placeOrder(qty = 2) {
      const ctx = await setup(5);
      await h.cart.add(ctx.customer.id, ctx.bySize[30], qty);
      const { order } = await h.orders.checkout(ctx.customer.id, CHECKOUT, newKey());
      return { ...ctx, order };
    }

    it('follows the full lifecycle, records history with the admin, and emits events', async () => {
      const { admin, order } = await placeOrder();
      for (const to of [OrderStatus.CONFIRMED, OrderStatus.CONTACTED, OrderStatus.SHIPPING, OrderStatus.DELIVERED]) {
        await h.orders.changeStatus(admin.actor, order.id, to);
      }
      const final = await h.orders.adminGet(admin.actor, order.id);
      expect(final.status).toBe(OrderStatus.DELIVERED);
      expect(final.statusHistory.map((s) => s.toStatus)).toEqual([
        'PENDING',
        'CONFIRMED',
        'CONTACTED',
        'SHIPPING',
        'DELIVERED',
      ]);
      expect(final.statusHistory.slice(1).every((s) => s.changedById === admin.user.id)).toBe(true);
      expect(changed.map((e) => `${e.from}->${e.to}`)).toEqual([
        'PENDING->CONFIRMED',
        'CONFIRMED->CONTACTED',
        'CONTACTED->SHIPPING',
        'SHIPPING->DELIVERED',
      ]);
    });

    it('rejects invalid transitions and non-admin actors', async () => {
      const { admin, customer, order } = await placeOrder();
      await expect(h.orders.changeStatus(admin.actor, order.id, OrderStatus.SHIPPING)).rejects.toMatchObject({
        code: 'INVALID_STATUS_TRANSITION',
      });
      await expect(
        h.orders.changeStatus(h.users.toActor(customer), order.id, OrderStatus.CONFIRMED),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });

      await h.orders.changeStatus(admin.actor, order.id, OrderStatus.CONFIRMED);
      await h.orders.changeStatus(admin.actor, order.id, OrderStatus.CONTACTED);
      await expect(
        h.orders.changeStatus(admin.actor, order.id, OrderStatus.CANCELLED, 'Mijoz rad etdi'),
      ).rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION' });
      expect(changed).toHaveLength(2);
    });

    it('lets only one of two concurrent admin actions win', async () => {
      const { admin, order } = await placeOrder();
      const results = await Promise.allSettled([
        h.orders.changeStatus(admin.actor, order.id, OrderStatus.CONFIRMED),
        h.orders.changeStatus(admin.actor, order.id, OrderStatus.CONFIRMED),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const history = await h.prisma.orderStatusHistory.count({ where: { orderId: order.id, toStatus: 'CONFIRMED' } });
      expect(history).toBe(1);
    });
  });

  describe('cancellation and stock restoration', () => {
    it('requires a reason', async () => {
      const { admin, customer, bySize } = await setup(5);
      await h.cart.add(customer.id, bySize[30], 1);
      const { order } = await h.orders.checkout(customer.id, CHECKOUT, newKey());
      await expect(h.orders.changeStatus(admin.actor, order.id, OrderStatus.CANCELLED)).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      await expect(h.orders.changeStatus(admin.actor, order.id, OrderStatus.CANCELLED, ' x ')).rejects.toMatchObject({
        code: 'VALIDATION',
      });
    });

    it.each([[OrderStatus.PENDING], [OrderStatus.CONFIRMED]])(
      'restores reserved stock exactly once when cancelled from %s',
      async (fromStatus) => {
        const { admin, customer, bySize } = await setup(5);
        await h.cart.add(customer.id, bySize[30], 2);
        await h.cart.add(customer.id, bySize[100], 1);
        const { order } = await h.orders.checkout(customer.id, CHECKOUT, newKey());
        expect(await stockOf(h, bySize[30])).toBe(3);
        if (fromStatus === OrderStatus.CONFIRMED) {
          await h.orders.changeStatus(admin.actor, order.id, OrderStatus.CONFIRMED);
          expect(await stockOf(h, bySize[30])).toBe(3); // confirming never deducts twice
        }

        const result = await h.orders.changeStatus(admin.actor, order.id, OrderStatus.CANCELLED, 'Mijoz bekor qildi');
        expect(result.order.status).toBe(OrderStatus.CANCELLED);
        expect(result.order.cancelReason).toBe('Mijoz bekor qildi');
        expect(result.order.stockReleased).toBe(true);
        expect(await stockOf(h, bySize[30])).toBe(5);
        expect(await stockOf(h, bySize[100])).toBe(5);

        await expect(
          h.orders.changeStatus(admin.actor, order.id, OrderStatus.CANCELLED, 'Yana bir bor'),
        ).rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION' });
        expect(await stockOf(h, bySize[30])).toBe(5);

        const last = result.order.statusHistory[result.order.statusHistory.length - 1];
        expect(last).toMatchObject({ toStatus: 'CANCELLED', reason: 'Mijoz bekor qildi', changedById: admin.user.id });
      },
    );

    it('restores stock once even when two admins cancel simultaneously', async () => {
      const { admin, customer, bySize } = await setup(5);
      await h.cart.add(customer.id, bySize[30], 4);
      const { order } = await h.orders.checkout(customer.id, CHECKOUT, newKey());
      expect(await stockOf(h, bySize[30])).toBe(1);

      const results = await Promise.allSettled([
        h.orders.changeStatus(admin.actor, order.id, OrderStatus.CANCELLED, 'Birinchi admin'),
        h.orders.changeStatus(admin.actor, order.id, OrderStatus.CANCELLED, 'Ikkinchi admin'),
        h.orders.changeStatus(admin.actor, order.id, OrderStatus.CANCELLED, 'Uchinchi admin'),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await stockOf(h, bySize[30])).toBe(5);
    });
  });

  describe('customer order access', () => {
    it('customers only see their own orders', async () => {
      const { customer, bySize } = await setup(5);
      const intruder = await newCustomer(h, 'Intruder');
      await h.cart.add(customer.id, bySize[30], 1);
      const { order } = await h.orders.checkout(customer.id, CHECKOUT, newKey());

      await expect(h.orders.getForUser(intruder.id, order.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect((await h.orders.listForUser(intruder.id, 0, 6)).total).toBe(0);
      const own = await h.orders.listForUser(customer.id, 0, 6);
      expect(own.items.map((o) => o.id)).toEqual([order.id]);
      expect((await h.orders.getForUser(customer.id, order.id)).id).toBe(order.id);
    });
  });

  describe('statistics', () => {
    it('counts only delivered orders as sales', async () => {
      const { admin, bySize } = await setup(10);
      const buyers = await Promise.all([newCustomer(h, 'A'), newCustomer(h, 'B'), newCustomer(h, 'C')]);
      const orders = [];
      for (const b of buyers) {
        await h.cart.add(b.id, bySize[30], 2);
        orders.push((await h.orders.checkout(b.id, CHECKOUT, newKey())).order);
      }
      for (const to of [OrderStatus.CONFIRMED, OrderStatus.CONTACTED, OrderStatus.SHIPPING, OrderStatus.DELIVERED]) {
        await h.orders.changeStatus(admin.actor, orders[0].id, to);
      }
      await h.orders.changeStatus(admin.actor, orders[1].id, OrderStatus.CANCELLED, 'Test bekor');

      const stats = await h.statistics.overview(admin.actor);
      expect(stats.totalCustomers).toBe(4); // setup() customer + 3 buyers; the admin is not counted
      expect(stats.totalOrders).toBe(3);
      expect(stats.byStatus).toMatchObject({ PENDING: 1, DELIVERED: 1, CANCELLED: 1, CONFIRMED: 0 });
      expect(stats.deliveredSales).toBe(2 * 85000);
      expect(stats.bestSellers).toEqual([{ productName: 'Sauvage', brand: 'Dior', quantity: 2, revenue: 170000 }]);
    });
  });
});

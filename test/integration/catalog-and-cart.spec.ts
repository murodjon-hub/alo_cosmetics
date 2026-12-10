import { UserRole } from '@prisma/client';
import { CHECKOUT, createHarness, describeDb, Harness, newAdmin, newCustomer, newKey, newProduct, resetDb } from './harness';
import { ADMIN_TG_ID } from '../helpers/config';

describeDb('Users, products and cart (PostgreSQL)', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h.prisma.$disconnect();
  });
  beforeEach(async () => {
    await resetDb(h.prisma);
  });

  describe('customer registration', () => {
    it('creates a user on first contact and updates the profile afterwards', async () => {
      const created = await h.users.registerOrUpdate({ id: 555000111, first_name: 'Ali', username: 'ali' });
      expect(created.telegramId).toBe(555000111n);
      expect(created.role).toBe(UserRole.CUSTOMER);

      const updated = await h.users.registerOrUpdate({ id: 555000111, first_name: 'Alijon', username: 'alijon' });
      expect(updated.id).toBe(created.id);
      expect(updated.firstName).toBe('Alijon');
      expect(await h.prisma.user.count()).toBe(1);
    });

    it('marks configured Telegram IDs as admins, regardless of username', async () => {
      const admin = await h.users.registerOrUpdate({ id: Number(ADMIN_TG_ID), first_name: 'Boss', username: 'random' });
      expect(admin.role).toBe(UserRole.ADMIN);
      const impostor = await h.users.registerOrUpdate({ id: 555000222, first_name: 'Boss', username: 'shop_admin' });
      expect(impostor.role).toBe(UserRole.CUSTOMER);
    });
  });

  describe('product management', () => {
    it('creates products with variants and edits them', async () => {
      const { actor } = await newAdmin(h);
      const { product, bySize } = await newProduct(h, actor, [
        { sizeMl: 100, price: 180000, stock: 3 },
        { sizeMl: 30, price: 85000, stock: 10 },
      ]);
      expect(product.variants.map((v) => v.sizeMl)).toEqual([30, 100]);

      const edited = await h.products.update(actor, product.id, { name: '  Sauvage   Elixir ', brand: 'Dior' });
      expect(edited.name).toBe('Sauvage Elixir');
      await h.products.updateVariant(actor, bySize[30], { price: 90000, stock: 7 });
      const v = await h.prisma.productVariant.findUniqueOrThrow({ where: { id: bySize[30] } });
      expect([v.price, v.stock]).toEqual([90000, 7]);

      await h.products.addVariant(actor, product.id, { sizeMl: 50, price: 120000, stock: 5 });
      await expect(h.products.addVariant(actor, product.id, { sizeMl: 50, price: 1, stock: 1 })).rejects.toMatchObject({
        code: 'DUPLICATE',
      });
    });

    it('validates input', async () => {
      const { actor } = await newAdmin(h);
      const { category } = await newProduct(h, actor, [{ sizeMl: 30, price: 1000, stock: 1 }]);
      await expect(
        h.products.create(actor, { categoryId: category.id, name: 'X', brand: 'B', description: '', variants: [] }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      await expect(
        h.products.create(actor, {
          categoryId: category.id,
          name: 'Valid name',
          brand: 'B',
          description: '',
          variants: [{ sizeMl: 30, price: -5, stock: 1 }],
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
    });

    it('hides deactivated products from customers and archives ordered products instead of deleting', async () => {
      const { actor } = await newAdmin(h);
      const customer = await newCustomer(h);
      const { product, bySize } = await newProduct(h, actor, [{ sizeMl: 50, price: 100000, stock: 5 }]);

      await h.products.setActive(actor, product.id, false);
      expect(await h.products.getForCustomer(product.id)).toBeNull();
      await expect(h.cart.add(customer.id, bySize[50])).rejects.toMatchObject({ code: 'PRODUCT_UNAVAILABLE' });
      await h.products.setActive(actor, product.id, true);

      await h.cart.add(customer.id, bySize[50], 1);
      await h.orders.checkout(customer.id, CHECKOUT, newKey());
      expect(await h.products.delete(actor, product.id)).toBe('archived');
      const archived = await h.prisma.product.findUniqueOrThrow({ where: { id: product.id } });
      expect(archived.isDeleted).toBe(true);
      expect(await h.prisma.orderItem.count({ where: { variantId: bySize[50] } })).toBe(1);

      const { product: fresh } = await newProduct(h, actor, [{ sizeMl: 30, price: 1000, stock: 1 }], 'Fresh');
      expect(await h.products.delete(actor, fresh.id)).toBe('deleted');
    });

    it('searches by name and brand, case-insensitively', async () => {
      const { actor } = await newAdmin(h);
      await newProduct(h, actor, [{ sizeMl: 30, price: 1000, stock: 1 }], 'Sauvage');
      expect((await h.products.search('sauv', 0, 6)).total).toBe(1);
      expect((await h.products.search('DIOR', 0, 6)).total).toBe(1);
      expect((await h.products.search('chanel', 0, 6)).total).toBe(0);
    });
  });

  describe('cart', () => {
    it('adds, merges, changes quantities, removes and totals', async () => {
      const { actor } = await newAdmin(h);
      const customer = await newCustomer(h);
      const { bySize } = await newProduct(h, actor, [
        { sizeMl: 30, price: 85000, stock: 10 },
        { sizeMl: 100, price: 180000, stock: 3 },
      ]);

      await h.cart.add(customer.id, bySize[30], 1);
      const merged = await h.cart.add(customer.id, bySize[30], 2);
      expect(merged.quantity).toBe(3);
      await h.cart.add(customer.id, bySize[100], 1);

      let cart = await h.cart.getCart(customer.id);
      expect(cart.total).toBe(3 * 85000 + 180000);
      expect(cart.itemCount).toBe(4);

      const line30 = cart.lines.find((l) => l.sizeMl === 30)!;
      await h.cart.changeQuantity(customer.id, line30.itemId, -1);
      await h.cart.remove(customer.id, cart.lines.find((l) => l.sizeMl === 100)!.itemId);
      cart = await h.cart.getCart(customer.id);
      expect(cart.lines).toHaveLength(1);
      expect(cart.total).toBe(2 * 85000);

      await h.cart.changeQuantity(customer.id, line30.itemId, -2); // reaching 0 removes the line
      expect((await h.cart.getCart(customer.id)).lines).toHaveLength(0);
    });

    it('prevents adding more than the available stock', async () => {
      const { actor } = await newAdmin(h);
      const customer = await newCustomer(h);
      const { bySize } = await newProduct(h, actor, [{ sizeMl: 100, price: 180000, stock: 2 }]);
      await h.cart.add(customer.id, bySize[100], 2);
      await expect(h.cart.add(customer.id, bySize[100], 1)).rejects.toMatchObject({
        code: 'OUT_OF_STOCK',
        params: expect.objectContaining({ available: 2 }),
      });
      const item = (await h.cart.getCart(customer.id)).lines[0];
      await expect(h.cart.setQuantity(customer.id, item.itemId, 3)).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
    });

    it('enforces the per-item quantity limit', async () => {
      const { actor } = await newAdmin(h);
      const customer = await newCustomer(h);
      const { bySize } = await newProduct(h, actor, [{ sizeMl: 30, price: 1000, stock: 500 }]);
      await expect(h.cart.add(customer.id, bySize[30], 21)).rejects.toMatchObject({ code: 'CART_LIMIT' });
    });

    it('isolates carts between users', async () => {
      const { actor } = await newAdmin(h);
      const alice = await newCustomer(h, 'Alice');
      const bob = await newCustomer(h, 'Bob');
      const { bySize } = await newProduct(h, actor, [{ sizeMl: 30, price: 1000, stock: 5 }]);
      await h.cart.add(alice.id, bySize[30], 1);
      const aliceItem = (await h.cart.getCart(alice.id)).lines[0].itemId;

      await expect(h.cart.remove(bob.id, aliceItem)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(h.cart.setQuantity(bob.id, aliceItem, 5)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect((await h.cart.getCart(alice.id)).lines[0].quantity).toBe(1);
      expect((await h.cart.getCart(bob.id)).lines).toHaveLength(0);
    });

    it('flags lines that became unavailable', async () => {
      const { actor } = await newAdmin(h);
      const customer = await newCustomer(h);
      const { bySize } = await newProduct(h, actor, [{ sizeMl: 30, price: 1000, stock: 5 }]);
      await h.cart.add(customer.id, bySize[30], 4);
      await h.products.updateVariant(actor, bySize[30], { stock: 2 });
      const cart = await h.cart.getCart(customer.id);
      expect(cart.hasUnavailable).toBe(true);
      expect(cart.lines[0].available).toBe(false);
    });
  });
});

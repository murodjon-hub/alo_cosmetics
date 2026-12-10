import { OrderStatus } from '@prisma/client';
import { AdminController } from '../../src/webapp/admin.controller';
import type { WebAppAuth } from '../../src/webapp/webapp-auth.guard';
import { CHECKOUT, createHarness, describeDb, Harness, newAdmin, newCustomer, newKey, resetDb, stockOf } from './harness';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);

describeDb('Admin page API (controller + real database)', () => {
  let h: Harness;
  let api: AdminController;
  let admin: WebAppAuth;
  let customer: WebAppAuth;
  const sendPhoto = jest.fn();

  beforeAll(async () => {
    h = await createHarness();
    const bot = { telegram: { sendPhoto } };
    api = new AdminController(h.config, h.categories, h.products, h.orders, h.users, h.statistics, { get: async () => null } as never, bot as never);
  });

  beforeEach(async () => {
    await resetDb(h.prisma);
    sendPhoto.mockReset();
    const a = await newAdmin(h);
    admin = { user: a.user, actor: a.actor, viaInitData: true };
    const c = await newCustomer(h);
    customer = { user: c, actor: h.users.toActor(c), viaInitData: true };
  });

  afterAll(async () => {
    await h.prisma.$disconnect();
  });

  async function seedProduct() {
    const category = await api.createCategory(admin, { name: 'Atirlar' });
    const product = await api.createProduct(admin, {
      categoryId: category.id,
      name: 'Sauvage',
      brand: 'Dior',
      description: '',
      variants: [
        { sizeMl: 50, price: 120000, stock: 5 },
        { sizeMl: 100, price: 180000, stock: 2 },
      ],
    });
    return { category, product };
  }

  it('manages categories, products and sizes', async () => {
    const { category, product } = await seedProduct();
    expect(product).toMatchObject({ name: 'Sauvage', isActive: true, hasPhoto: false, category: { id: category.id } });
    expect(product.variants.map((v) => v.sizeMl)).toEqual([50, 100]);

    const renamed = await api.updateProduct(admin, product.id, { name: 'Sauvage Elixir' });
    expect(renamed.name).toBe('Sauvage Elixir');

    const v50 = product.variants[0];
    const repriced = await api.updateVariant(admin, v50.id, { price: 99000, stock: 9 });
    expect(repriced.variants.find((v) => v.id === v50.id)).toMatchObject({ price: 99000, stock: 9 });

    const withNew = await api.addVariant(admin, product.id, { sizeMl: 30, price: 70000, stock: 1 });
    expect(withNew.variants).toHaveLength(3);
    await expect(api.addVariant(admin, product.id, { sizeMl: 30, price: 1, stock: 1 })).rejects.toMatchObject({ code: 'DUPLICATE' });

    const hidden = await api.setVariantActive(admin, v50.id, { isActive: false });
    expect(hidden.variants.find((v) => v.id === v50.id)?.isActive).toBe(false);

    const removed = await api.deleteVariant(admin, withNew.variants.find((v) => v.sizeMl === 30)!.id);
    expect(removed.result).toBe('deleted');
    expect(removed.product.variants).toHaveLength(2);

    expect((await api.setProductActive(admin, product.id, { isActive: false })).isActive).toBe(false);
    const list = await api.listProducts(admin, {});
    expect(list).toMatchObject({ total: 1, items: [{ id: product.id, isActive: false }] });

    const cats = await api.listCategories(admin);
    expect(cats).toEqual([expect.objectContaining({ id: category.id, productCount: 1, isActive: true })]);
    expect(await api.updateCategory(admin, category.id, { name: 'Parfyum', isActive: false })).toMatchObject({ name: 'Parfyum', isActive: false });

    expect(await api.deleteProduct(admin, product.id)).toEqual({ result: 'deleted' });
    expect((await api.listProducts(admin, {})).total).toBe(0);
  });

  it('stores an uploaded photo through Telegram and ignores client-supplied file ids', async () => {
    const { product } = await seedProduct();
    await api.updateProduct(admin, product.id, { photoFileId: 'forged' });
    expect((await h.prisma.product.findUniqueOrThrow({ where: { id: product.id } })).photoFileId).toBeNull();

    sendPhoto.mockResolvedValue({ photo: [{ file_id: 'small' }, { file_id: 'large' }] });
    const updated = await api.uploadPhoto(admin, product.id, { body: JPEG } as never);
    expect(updated.hasPhoto).toBe(true);
    expect(sendPhoto).toHaveBeenCalledWith(Number(admin.user.telegramId), { source: JPEG }, expect.any(Object));
    expect((await h.prisma.product.findUniqueOrThrow({ where: { id: product.id } })).photoFileId).toBe('large');

    await expect(api.uploadPhoto(admin, product.id, { body: Buffer.from('not an image at all') } as never)).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(api.uploadPhoto(admin, product.id, { body: {} } as never)).rejects.toMatchObject({ code: 'VALIDATION' });
    sendPhoto.mockRejectedValue(new Error('chat not found'));
    await expect(api.uploadPhoto(admin, product.id, { body: JPEG } as never)).rejects.toMatchObject({ status: 502 });
  });

  it('lists orders, changes status and restores stock on cancel', async () => {
    const { product } = await seedProduct();
    const v50 = product.variants[0];
    await h.cart.add(customer.user.id, v50.id, 2);
    const cart = await h.cart.getCart(customer.user.id);
    const { order } = await h.orders.checkout(customer.user.id, CHECKOUT, newKey(), cart.total);
    expect(await stockOf(h, v50.id)).toBe(3);

    const list = await api.listOrders(admin, { status: OrderStatus.PENDING });
    expect(list.items).toEqual([expect.objectContaining({ id: order.id, status: 'PENDING', customerName: CHECKOUT.customerName })]);
    expect((await api.listOrders(admin, { status: OrderStatus.DELIVERED })).total).toBe(0);

    const detail = await api.getOrder(admin, order.id);
    expect(detail.nextStatuses).toEqual(['CONFIRMED', 'CANCELLED']);
    expect(detail.customer.telegramId).toBe(customer.user.telegramId.toString());
    expect(detail.items).toEqual([expect.objectContaining({ name: 'Sauvage', quantity: 2, lineTotal: 240000 })]);
    expect(() => JSON.stringify(detail)).not.toThrow(); // no BigInt leaks

    const confirmed = await api.changeStatus(admin, order.id, { status: OrderStatus.CONFIRMED });
    expect(confirmed.status).toBe('CONFIRMED');
    await expect(api.changeStatus(admin, order.id, { status: OrderStatus.DELIVERED })).rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION' });
    await expect(api.changeStatus(admin, order.id, { status: OrderStatus.CANCELLED })).rejects.toMatchObject({ code: 'VALIDATION' });

    const cancelled = await api.changeStatus(admin, order.id, { status: OrderStatus.CANCELLED, reason: 'Mijoz rad etdi' });
    expect(cancelled).toMatchObject({ status: 'CANCELLED', cancelReason: 'Mijoz rad etdi', nextStatuses: [] });
    expect(await stockOf(h, v50.id)).toBe(5);

    const overview = await api.overview(admin);
    expect(overview.stats).toMatchObject({ totalOrders: 1, totalCustomers: 1, byStatus: expect.objectContaining({ CANCELLED: 1 }) });
    const customers = await api.listCustomers(admin, {});
    expect(customers.items).toEqual([expect.objectContaining({ telegramId: customer.user.telegramId.toString() })]);
    expect(() => JSON.stringify(customers)).not.toThrow();
  });

  it('refuses every call made with a non-admin identity', async () => {
    const { product } = await seedProduct();
    const forbidden = { code: 'FORBIDDEN' };
    await expect(api.overview(customer)).rejects.toMatchObject(forbidden);
    await expect(api.listOrders(customer, {})).rejects.toMatchObject(forbidden);
    await expect(api.listProducts(customer, {})).rejects.toMatchObject(forbidden);
    await expect(api.updateProduct(customer, product.id, { name: 'Hacked' })).rejects.toMatchObject(forbidden);
    await expect(api.deleteProduct(customer, product.id)).rejects.toMatchObject(forbidden);
    await expect(api.uploadPhoto(customer, product.id, { body: JPEG } as never)).rejects.toMatchObject(forbidden);
    await expect(api.createCategory(customer, { name: 'Yangi' })).rejects.toMatchObject(forbidden);
    await expect(api.listCustomers(customer, {})).rejects.toMatchObject(forbidden);
    expect(sendPhoto).not.toHaveBeenCalled();
  });
});

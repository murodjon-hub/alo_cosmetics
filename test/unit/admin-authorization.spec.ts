import { DomainError } from '../../src/common/errors/domain-error';
import { AdminPolicy } from '../../src/common/guards/admin-policy.service';
import { parseAdminIds } from '../../src/config/app-config.service';
import { AdminSettingsService } from '../../src/modules/admin/admin-settings.service';
import { CategoriesService } from '../../src/modules/categories/categories.service';
import { OrderEvents } from '../../src/modules/orders/order-events';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { ProductsService } from '../../src/modules/products/products.service';
import { StatisticsService } from '../../src/modules/statistics/statistics.service';
import { UsersService } from '../../src/modules/users/users.service';
import { ADMIN_TG_ID, CUSTOMER_TG_ID, makeConfig } from '../helpers/config';

/** A Prisma double that fails the test if a service touches the database. */
const untouchablePrisma = new Proxy(
  {},
  {
    get: (_t, prop) => {
      throw new Error(`Database accessed (${String(prop)}) before authorization`);
    },
  },
) as never;

describe('Admin authorization', () => {
  const config = makeConfig();
  const policy = new AdminPolicy(config);
  const admin = { userId: 'a', telegramId: ADMIN_TG_ID };
  const customer = { userId: 'c', telegramId: CUSTOMER_TG_ID };

  it('parses ADMIN_TELEGRAM_IDS as numeric IDs, ignoring junk', () => {
    expect([...parseAdminIds(' 1, 22 ,abc,,333 ')]).toEqual([1n, 22n, 333n]);
    expect(parseAdminIds(undefined).size).toBe(0);
  });

  it('recognises admins only by Telegram ID', () => {
    expect(policy.isAdmin(ADMIN_TG_ID)).toBe(true);
    expect(policy.isAdmin(Number(ADMIN_TG_ID))).toBe(true);
    expect(policy.isAdmin(CUSTOMER_TG_ID)).toBe(false);
    expect(policy.isAdmin(undefined)).toBe(false);
    expect(policy.isAdmin(null)).toBe(false);
  });

  it('assertAdmin throws FORBIDDEN for customers and missing actors', () => {
    expect(() => policy.assertAdmin(admin)).not.toThrow();
    expect(() => policy.assertAdmin(customer)).toThrow(DomainError);
    expect(() => policy.assertAdmin(null)).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
  });

  describe('admin business services reject non-admins before any DB access', () => {
    const products = new ProductsService(untouchablePrisma, policy);
    const categories = new CategoriesService(untouchablePrisma, policy);
    const orders = new OrdersService(untouchablePrisma, policy, config, new OrderEvents());
    const users = new UsersService(untouchablePrisma, policy);
    const stats = new StatisticsService(untouchablePrisma, policy);
    const settings = new AdminSettingsService(config, policy);

    const forbidden = expect.objectContaining({ code: 'FORBIDDEN' });
    const calls: [string, () => unknown][] = [
      ['products.adminList', () => products.adminList(customer, 0, 6)],
      ['products.create', () => products.create(customer, {} as never)],
      ['products.update', () => products.update(customer, 'x', { name: 'x' })],
      ['products.delete', () => products.delete(customer, 'x')],
      ['products.setActive', () => products.setActive(customer, 'x', false)],
      ['products.updateVariant', () => products.updateVariant(customer, 'x', { stock: 1 })],
      ['categories.listAll', () => categories.listAll(customer)],
      ['categories.create', () => categories.create(customer, 'Yangi')],
      ['categories.setActive', () => categories.setActive(customer, 'x', false)],
      ['orders.adminList', () => orders.adminList(customer, {}, 0, 6)],
      ['orders.adminGet', () => orders.adminGet(customer, 'x')],
      ['orders.changeStatus', () => orders.changeStatus(customer, 'x', 'CONFIRMED')],
      ['users.listCustomers', () => users.listCustomers(customer, 0, 6)],
      ['users.getCustomer', () => users.getCustomer(customer, 'x')],
      ['statistics.overview', () => stats.overview(customer)],
      ['settings.snapshot', () => settings.snapshot(customer)],
    ];

    it.each(calls)('%s', async (_name, call) => {
      await expect(Promise.resolve().then(call)).rejects.toEqual(forbidden);
    });
  });

  it('settings snapshot never exposes secrets', () => {
    const snapshot = new AdminSettingsService(config, policy).snapshot(admin);
    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain('test-token');
    expect(serialized).not.toContain('postgresql');
    expect(snapshot.adminCount).toBe(2);
  });
});

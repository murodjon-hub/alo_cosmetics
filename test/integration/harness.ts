import { Logger } from '@nestjs/common';
import { User } from '@prisma/client';
import { Actor, AdminPolicy } from '../../src/common/guards/admin-policy.service';
import { PrismaService } from '../../src/database/prisma.service';
import { CartService } from '../../src/modules/cart/cart.service';
import { CategoriesService } from '../../src/modules/categories/categories.service';
import { OrderEvents } from '../../src/modules/orders/order-events';
import { CheckoutDto, OrdersService } from '../../src/modules/orders/orders.service';
import { ProductsService } from '../../src/modules/products/products.service';
import { StatisticsService } from '../../src/modules/statistics/statistics.service';
import { UsersService } from '../../src/modules/users/users.service';
import { ADMIN_TG_ID, makeConfig } from '../helpers/config';

/**
 * Integration tests run against a real PostgreSQL database given by TEST_DATABASE_URL
 * (migrations must be applied). Without it the suites are skipped.
 *   npm run db:embedded            # local PostgreSQL 16, no Docker needed
 *   TEST_DATABASE_URL=postgresql://perfume:perfume@localhost:54329/perfume_test npm run test:integration
 */
export const TEST_DB_URL = process.env.TEST_DATABASE_URL;
export const describeDb = TEST_DB_URL ? describe : describe.skip;

export interface Harness {
  prisma: PrismaService;
  config: ReturnType<typeof makeConfig>;
  events: OrderEvents;
  users: UsersService;
  categories: CategoriesService;
  products: ProductsService;
  cart: CartService;
  orders: OrdersService;
  statistics: StatisticsService;
}

export async function createHarness(): Promise<Harness> {
  Logger.overrideLogger(false);
  process.env.DATABASE_URL = TEST_DB_URL;
  const prisma = new PrismaService();
  await prisma.$connect();
  const config = makeConfig();
  const policy = new AdminPolicy(config);
  const events = new OrderEvents();
  return {
    prisma,
    config,
    events,
    users: new UsersService(prisma, policy),
    categories: new CategoriesService(prisma, policy),
    products: new ProductsService(prisma, policy),
    cart: new CartService(prisma, config),
    orders: new OrdersService(prisma, policy, config, events),
    statistics: new StatisticsService(prisma, policy),
  };
}

export async function resetDb(prisma: PrismaService): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE "OrderStatusHistory", "OrderItem", "Order", "CartItem", "ProductVariant", "Product", "Category", "User", "BotSession" RESTART IDENTITY CASCADE',
  );
}

let telegramSeq = 200000000;

export async function newCustomer(h: Harness, name = 'Ali'): Promise<User> {
  return h.users.registerOrUpdate({ id: telegramSeq++, first_name: name, username: `user${telegramSeq}` });
}

export async function newAdmin(h: Harness): Promise<{ user: User; actor: Actor }> {
  const user = await h.users.registerOrUpdate({ id: Number(ADMIN_TG_ID), first_name: 'Admin' });
  return { user, actor: h.users.toActor(user) };
}

/** Creates an active category + product with the given sizes; returns variant ids by size. */
export async function newProduct(
  h: Harness,
  actor: Actor,
  variants: { sizeMl: number; price: number; stock: number }[],
  name = 'Sauvage',
) {
  const category =
    (await h.prisma.category.findFirst({ where: { name: 'Erkaklar' } })) ??
    (await h.categories.create(actor, 'Erkaklar'));
  const product = await h.products.create(actor, {
    categoryId: category.id,
    name,
    brand: 'Dior',
    description: 'Test',
    variants,
  });
  const bySize = Object.fromEntries(product.variants.map((v) => [v.sizeMl, v.id])) as Record<number, string>;
  return { product, category, bySize };
}

export const CHECKOUT: CheckoutDto = {
  customerName: 'Ali Valiyev',
  phone: '+82 10-1234-5678',
  address: 'Seoul, Gangnam-gu, Teheran-ro 1',
  note: 'Kechqurun',
};

let keySeq = 0;
export const newKey = (): string => `testkey${Date.now()}${keySeq++}`;

export async function stockOf(h: Harness, variantId: string): Promise<number> {
  return (await h.prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).stock;
}

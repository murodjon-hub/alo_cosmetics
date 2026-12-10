/**
 * End-to-end through the real Telegram pipeline: raw updates → middleware → session (PostgreSQL)
 * → handlers/scenes → services → DB, with only the outgoing Telegram HTTP API stubbed.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Telegram, Telegraf } from 'telegraf';
import type { InlineKeyboardMarkup, Update } from 'telegraf/types';
import { ADMIN_TG_ID } from '../helpers/config';
import { describeDb, resetDb, TEST_DB_URL } from './harness';

beforeAll(async () => {
  // Start from a clean database once; individual tests keep user rows (see beforeEach).
  if (!TEST_DB_URL) return;
  const { PrismaClient } = await import('@prisma/client');
  const client = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } });
  await resetDb(client as never);
  await client.$disconnect();
});

const CUSTOMER = { id: 300000001, is_bot: false, first_name: 'Ali' };
const OTHER = { id: 300000002, is_bot: false, first_name: 'Vali' };
const ADMIN = { id: Number(ADMIN_TG_ID), is_bot: false, first_name: 'Admin' };
type TgUser = typeof CUSTOMER;

interface ApiCall {
  method: string;
  payload: Record<string, any>;
}

describeDb('Telegram bot flows (end-to-end)', () => {
  let app: INestApplication;
  let bot: Telegraf<any>;
  let prisma: any;
  const calls: ApiCall[] = [];
  let updateId = 1;
  let messageId = 1000;

  beforeAll(async () => {
    Object.assign(process.env, {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      BOT_TOKEN: '123456:e2e-test-token',
      ADMIN_TELEGRAM_IDS: String(ADMIN_TG_ID),
      BOT_MODE: 'polling',
      DATABASE_URL: TEST_DB_URL,
      CURRENCY: 'KRW',
      CURRENCY_DECIMALS: '0',
    });

    // Every Telegram instance (Telegraf creates one per update) goes through this stub.
    jest.spyOn(Telegram.prototype, 'callApi').mockImplementation((async (method: string, payload: any) => {
      calls.push({ method, payload: payload ?? {} });
      if (method === 'getMe') return { id: 1, is_bot: true, first_name: 'Shop', username: 'shop_bot' };
      if (['sendMessage', 'sendPhoto', 'editMessageText', 'editMessageMedia'].includes(method)) {
        return { message_id: ++messageId, date: 0, chat: { id: payload.chat_id, type: 'private' }, text: payload.text ?? '' };
      }
      return true;
    }) as never);

    // Rate limits are covered by unit tests; here the same users act faster than any human.
    const { RateLimitService } = await import('../../src/bot/services/rate-limit.service');
    jest.spyOn(RateLimitService.prototype, 'allow').mockReturnValue(true);
    const { AppModule } = await import('../../src/app.module');
    const { BotService } = await import('../../src/bot/bot.service');
    const { BotUpdate } = await import('../../src/bot/bot.update');
    const { TELEGRAF_BOT } = await import('../../src/bot/bot.constants');
    const { PrismaService } = await import('../../src/database/prisma.service');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(BotService) // no polling/webhook in tests
      .useValue({})
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
    moduleRef.get(BotUpdate).register();
    bot = moduleRef.get(TELEGRAF_BOT);
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    await app?.close();
    jest.restoreAllMocks();
  });

  beforeEach(async () => {
    // Users are kept: the auth middleware caches user rows in memory for a few minutes.
    await prisma.$executeRawUnsafe(
      'TRUNCATE "OrderStatusHistory", "OrderItem", "Order", "CartItem", "ProductVariant", "Product", "Category", "BotSession" RESTART IDENTITY CASCADE',
    );
    calls.length = 0;
    const category = await prisma.category.create({ data: { name: 'Erkaklar' } });
    await prisma.product.create({
      data: {
        categoryId: category.id,
        name: 'Sauvage',
        brand: 'Dior',
        description: 'Yangi <b>hid</b> & kuch',
        variants: { create: [{ sizeMl: 50, price: 120000, stock: 3 }] },
      },
    });
  });

  // ---------------------------------------------------------------- helpers
  const chat = (u: TgUser) => ({ id: u.id, type: 'private' as const, first_name: u.first_name });

  async function send(u: TgUser, text: string): Promise<void> {
    const entities = text.startsWith('/') ? [{ type: 'bot_command', offset: 0, length: text.split(' ')[0].length }] : undefined;
    await bot.handleUpdate({
      update_id: updateId++,
      message: { message_id: ++messageId, date: Date.now() / 1000, chat: chat(u), from: u, text, entities },
    } as unknown as Update);
  }

  async function sendContact(u: TgUser, phone: string, ownerId: number): Promise<void> {
    await bot.handleUpdate({
      update_id: updateId++,
      message: {
        message_id: ++messageId,
        date: Date.now() / 1000,
        chat: chat(u),
        from: u,
        contact: { phone_number: phone, first_name: u.first_name, user_id: ownerId },
      },
    } as unknown as Update);
  }

  /** Press an inline button; pass `onMessage` to press it on a specific (e.g. the same) message. */
  async function press(u: TgUser, data: string, onMessage = ++messageId): Promise<void> {
    await bot.handleUpdate({
      update_id: updateId++,
      callback_query: {
        id: String(updateId),
        from: u,
        chat_instance: '1',
        data,
        message: { message_id: onMessage, date: Date.now() / 1000, chat: chat(u), text: 'previous' },
      },
    } as unknown as Update);
  }

  const sentTo = (u: TgUser) => calls.filter((c) => c.method === 'sendMessage' && c.payload.chat_id === u.id);
  const lastText = () =>
    [...calls].reverse().find((c) => c.method !== 'answerCallbackQuery' && typeof c.payload.text === 'string')
      ?.payload.text as string;
  const answers = () => calls.filter((c) => c.method === 'answerCallbackQuery');

  function buttons(): { text: string; callback_data?: string }[] {
    const withKb = [...calls].reverse().find((c) => c.payload.reply_markup?.inline_keyboard);
    return ((withKb?.payload.reply_markup as InlineKeyboardMarkup)?.inline_keyboard ?? []).flat() as any;
  }
  function button(match: RegExp): string {
    const b = buttons().find((x) => match.test(x.text) || match.test(x.callback_data ?? ''));
    if (!b?.callback_data) throw new Error(`Button ${match} not found in ${JSON.stringify(buttons())}`);
    return b.callback_data;
  }

  async function addProductToCart(u: TgUser): Promise<void> {
    await send(u, '🛍 Mahsulotlar');
    await press(u, button(/Erkaklar/));
    await press(u, button(/Sauvage/));
    expect(lastText()).toContain('&lt;b&gt;hid&lt;/b&gt; &amp; kuch'); // user content is HTML-escaped
    await press(u, button(/Savatchaga qo‘shish/));
    expect(answers().pop()?.payload.text).toMatch(/savatchaga qo‘shildi/);
  }

  async function checkout(u: TgUser): Promise<void> {
    await send(u, '🛒 Savatcham');
    await press(u, button(/^co$/));
    await send(u, 'Ali Valiyev');
    await sendContact(u, '821012345678', u.id);
    await send(u, 'Seoul, Gangnam-gu, Teheran-ro 1');
    await press(u, button(/O‘tkazib yuborish/));
    expect(lastText()).toContain('Buyurtmangizni tekshiring');
    await press(u, button(/^co:ok$/));
  }

  // ---------------------------------------------------------------- tests
  it('greets new users in Uzbek and registers them', async () => {
    await send(CUSTOMER, '/start');
    expect(lastText()).toContain('xush kelibsiz');
    const keyboard = sentTo(CUSTOMER).pop()!.payload.reply_markup.keyboard.flat().map((b: any) => b.text ?? b);
    expect(keyboard).toEqual(expect.arrayContaining(['🛍 Mahsulotlar', '🔎 Qidirish', '🛒 Savatcham', '📦 Buyurtmalarim', '📞 Aloqa']));
    expect(keyboard).not.toContain('🔐 Admin panel');
    expect(await prisma.user.count({ where: { telegramId: BigInt(CUSTOMER.id) } })).toBe(1);
  });

  it('runs the full purchase: catalog → cart → checkout → admin notification → status update', async () => {
    await addProductToCart(CUSTOMER);
    await checkout(CUSTOMER);

    expect(lastText()).toContain('Buyurtmangiz qabul qilindi');
    const order = await prisma.order.findFirstOrThrow({ include: { items: true } });
    expect(order).toMatchObject({ status: 'PENDING', totalAmount: 120000, phone: '+821012345678', customerName: 'Ali Valiyev' });
    expect((await prisma.productVariant.findFirstOrThrow()).stock).toBe(2);

    const adminMsg = sentTo(ADMIN).find((c) => c.payload.text.includes('YANGI BUYURTMA'));
    expect(adminMsg).toBeDefined();
    expect(adminMsg!.payload.text).toContain('tg://user?id=300000001');

    // Admin confirms straight from the notification → customer is notified once
    calls.length = 0;
    const confirmData = (adminMsg!.payload.reply_markup.inline_keyboard.flat() as any[]).find((b) =>
      /Tasdiqlash/.test(b.text),
    ).callback_data;
    await press(ADMIN, confirmData);
    expect((await prisma.order.findFirstOrThrow()).status).toBe('CONFIRMED');
    const notices = sentTo(CUSTOMER);
    expect(notices).toHaveLength(1);
    expect(notices[0].payload.text).toContain('tasdiqlandi');
  });

  it('ignores repeated confirmation clicks (no duplicate order)', async () => {
    await addProductToCart(CUSTOMER);
    await send(CUSTOMER, '🛒 Savatcham');
    await press(CUSTOMER, button(/^co$/));
    await send(CUSTOMER, 'Ali Valiyev');
    await sendContact(CUSTOMER, '821012345678', CUSTOMER.id);
    await send(CUSTOMER, 'Seoul, Gangnam-gu, Teheran-ro 1');
    await press(CUSTOMER, button(/O‘tkazib yuborish/));
    const summaryMessage = messageId; // id the stub assigned to the summary message

    // Rapid double tap on the same summary message, processed concurrently.
    await Promise.all([press(CUSTOMER, 'co:ok', summaryMessage), press(CUSTOMER, 'co:ok', summaryMessage)]);
    expect(await prisma.order.count()).toBe(1);

    // A late third tap: the dialogue is finished, the button is reported as expired.
    await press(CUSTOMER, 'co:ok', summaryMessage + 999);
    expect(await prisma.order.count()).toBe(1);
    expect(answers().pop()?.payload.text).toMatch(/eskirgan/);
  });

  it('rejects a forwarded contact that is not the customer’s own number', async () => {
    await addProductToCart(CUSTOMER);
    await send(CUSTOMER, '🛒 Savatcham');
    await press(CUSTOMER, button(/^co$/));
    await send(CUSTOMER, 'Ali Valiyev');
    await sendContact(CUSTOMER, '821099999999', OTHER.id);
    expect(lastText()).toContain('o‘zingizning raqamingizni');
  });

  it('keeps the admin panel closed to customers, even with crafted callbacks', async () => {
    await addProductToCart(CUSTOMER);
    await checkout(CUSTOMER);
    const order = await prisma.order.findFirstOrThrow();

    await send(OTHER, '/admin');
    expect(lastText()).toContain('faqat administratorlar');
    await send(OTHER, '📊 Statistika');
    expect(lastText()).toContain('faqat administratorlar');
    await press(OTHER, `a:os:${order.id}:C`);
    expect(answers().pop()?.payload.text).toContain('faqat administratorlar');
    expect((await prisma.order.findFirstOrThrow()).status).toBe('PENDING');

    // and customers cannot open someone else's order
    await press(OTHER, `o:${order.id}`);
    expect(answers().pop()?.payload.text).toMatch(/topilmadi/);
  });

  it('lets an admin cancel with a reason, restoring stock and notifying the customer', async () => {
    await addProductToCart(CUSTOMER);
    await checkout(CUSTOMER);
    const order = await prisma.order.findFirstOrThrow();

    await send(ADMIN, '/admin');
    expect(lastText()).toContain('Admin panel');
    await send(ADMIN, '🆕 Yangi buyurtmalar');
    await press(ADMIN, button(/PF-000001/));
    const cancelButton = button(/Bekor qilish/);
    calls.length = 0;
    await press(ADMIN, cancelButton);
    expect(lastText()).toContain('bekor qilish sababini');
    await send(ADMIN, 'Mijoz telefonni ko‘tarmadi');

    const cancelled = await prisma.order.findFirstOrThrow({ where: { id: order.id } });
    expect(cancelled).toMatchObject({ status: 'CANCELLED', cancelReason: 'Mijoz telefonni ko‘tarmadi', stockReleased: true });
    expect((await prisma.productVariant.findFirstOrThrow()).stock).toBe(3);
    const notice = sentTo(CUSTOMER).pop()!.payload.text;
    expect(notice).toContain('bekor qilindi');
    expect(notice).toContain('telefonni');
  });

  it('lets an admin create a category and a product through dialogues', async () => {
    await send(ADMIN, '/admin');
    await send(ADMIN, '📂 Kategoriyalar');
    await press(ADMIN, button(/Yangi kategoriya/));
    await send(ADMIN, 'Ayollar');
    expect(lastText()).toContain('Ayollar');

    await send(ADMIN, '🛍 Mahsulotlar boshqaruvi');
    await press(ADMIN, button(/Yangi mahsulot/));
    await send(ADMIN, 'Libre');
    await send(ADMIN, 'YSL');
    await press(ADMIN, button(/Ayollar/));
    await press(ADMIN, button(/O‘tkazib yuborish/)); // description
    await press(ADMIN, button(/O‘tkazib yuborish/)); // photo
    await send(ADMIN, '30 95 000 7\n90 189000 3');
    expect(lastText()).toContain('Ko‘rib chiqing');
    await press(ADMIN, button(/Saqlash/));

    const product = await prisma.product.findFirstOrThrow({ where: { name: 'Libre' }, include: { variants: true, category: true } });
    expect(product.brand).toBe('YSL');
    expect(product.category.name).toBe('Ayollar');
    expect(product.variants.map((v: any) => [v.sizeMl, v.price, v.stock]).sort()).toEqual([
      [30, 95000, 7],
      [90, 189000, 3],
    ]);
  });

  it('searches products and answers unknown input politely', async () => {
    await send(CUSTOMER, '🔎 Qidirish');
    await send(CUSTOMER, 'dior');
    expect(lastText()).toContain('«dior» bo‘yicha natijalar');
    expect(buttons().some((b) => /Sauvage/.test(b.text))).toBe(true);
    await send(CUSTOMER, 'salom');
    expect(lastText()).toContain('menyudan foydalaning');
  });
});

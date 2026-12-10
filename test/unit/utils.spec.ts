import { randomUUID } from 'node:crypto';
import { OrderStatus } from '@prisma/client';
import { CB, cb, MAX_CALLBACK_BYTES, RX, statusCode, statusFromCode } from '../../src/bot/callbacks';
import { cleanText, escapeHtml, escapeHtmlFit, truncate } from '../../src/common/utils/html';
import { redactSecrets, safeErrorSerializer } from '../../src/common/utils/log-redact';
import { formatMoney, parseMoney } from '../../src/common/utils/money';
import { KeyedMutex, RateLimiter } from '../../src/common/utils/rate-limiter';
import { normalizePhone } from '../../src/common/utils/validate';
import { validateEnv } from '../../src/config/env.validation';
import { parseVariantLines } from '../../src/modules/products/products.dto';

const KRW = { code: 'KRW', decimals: 0 };
const USD = { code: 'USD', decimals: 2 };

describe('money', () => {
  it('formats minor units', () => {
    expect(formatMoney(125000, KRW)).toBe('125 000 ₩');
    expect(formatMoney(0, KRW)).toBe('0 ₩');
    expect(formatMoney(1250000, { code: 'UZS', decimals: 0 })).toBe("1 250 000 so'm");
    expect(formatMoney(1250, USD)).toBe('12.50 $');
    expect(formatMoney(1500, { code: 'GBP', decimals: 2 })).toBe('15.00 GBP');
  });

  it('parses admin input into minor units', () => {
    expect(parseMoney('125000', KRW)).toBe(125000);
    expect(parseMoney('125 000', KRW)).toBe(125000);
    expect(parseMoney('12.5', USD)).toBe(1250);
    expect(parseMoney('12,50', USD)).toBe(1250);
    expect(parseMoney('12.5', KRW)).toBeNull();
    expect(parseMoney('0', KRW)).toBeNull();
    expect(parseMoney('-5', KRW)).toBeNull();
    expect(parseMoney('abc', KRW)).toBeNull();
    expect(parseMoney('99999999999', KRW)).toBeNull();
  });
});

describe('html', () => {
  it('escapes Telegram HTML special characters', () => {
    expect(escapeHtml('<b>"Tom & Jerry"</b>')).toBe('&lt;b&gt;&quot;Tom &amp; Jerry&quot;&lt;/b&gt;');
    expect(escapeHtml(undefined)).toBe('');
  });

  it('fits escaped text into a budget without breaking entities', () => {
    const fitted = escapeHtmlFit('&&&&&&&&&&', 12);
    expect(fitted.length).toBeLessThanOrEqual(12);
    expect(fitted).not.toMatch(/&(?!amp;)/);
    expect(truncate('abcdef', 4)).toBe('abc…');
  });

  it('cleans user text', () => {
    expect(cleanText('  Ali\u0000   Valiyev \t ')).toBe('Ali Valiyev');
  });
});

describe('phone normalisation', () => {
  it.each([
    ['+998 (90) 123-45-67', '+998901234567'],
    ['90 123 45 67', '+998901234567'],
    ['901234567', '+998901234567'],
    ['998 99 765 43 21', '+998997654321'],
    ['+82 10-1234-5678', '+821012345678'], // foreign numbers still work with "+"
  ])('%s → %s', (input, expected) => expect(normalizePhone(input)).toBe(expected));

  it.each(['12345', 'phone', '+1-800-FLOWERS', '1'.repeat(20), '+998 90 123 45', '010 1234 5678'])('rejects %s', (input) =>
    expect(normalizePhone(input)).toBeNull(),
  );
});

describe('callback data', () => {
  const id = randomUUID();

  it('every builder stays within 64 bytes, even with UUIDs', () => {
    const samples = [
      CB.categoryPage(id, 99999),
      CB.product(id),
      CB.addVariant(id),
      CB.cartInc(id),
      CB.myOrders(99999),
      CB.aOrders('A', 99999),
      CB.aOrderStatus(id, OrderStatus.CANCELLED),
      CB.aProductsByCategory(id, 99999),
      CB.aProductEdit('n', id),
      CB.aProductDeleteYes(id),
      CB.aVariantPrice(id),
      CB.aFlowPickCategory(id),
      CB.aCategoryRename(id),
      CB.aCustomers(99999),
      CB.aCustomer(id),
    ];
    for (const s of samples) expect(Buffer.byteLength(s)).toBeLessThanOrEqual(MAX_CALLBACK_BYTES);
  });

  it('builders round-trip through the action regexes', () => {
    expect(RX.categoryPage.exec(CB.categoryPage(id, 3))?.slice(1)).toEqual([id, '3']);
    expect(RX.aOrderStatus.exec(CB.aOrderStatus(id, OrderStatus.SHIPPING))?.slice(1)).toEqual([id, 'S']);
    expect(RX.aProductEdit.exec(CB.aProductEdit('f', id))?.slice(1)).toEqual(['f', id]);
    expect(RX.cartDec.exec(CB.cartDec(id))?.[1]).toBe(id);
    expect(RX.product.test(CB.productBack)).toBe(false);
    expect(RX.searchPage.test(CB.searchCancel)).toBe(false);
  });

  it('maps status codes both ways', () => {
    for (const s of Object.values(OrderStatus)) expect(statusFromCode(statusCode(s))).toBe(s);
    expect(statusFromCode('Z')).toBeUndefined();
  });

  it('refuses oversize data', () => {
    expect(() => cb('x'.repeat(65))).toThrow();
  });
});

describe('variant line parsing', () => {
  const parse = (t: string) => parseVariantLines(t, (raw) => parseMoney(raw, KRW));

  it('parses multiple lines and sorts by size', () => {
    expect(parse('100 180000 3\n30ml 85 000 10\n50 120000 0')).toEqual([
      { sizeMl: 30, price: 85000, stock: 10 },
      { sizeMl: 50, price: 120000, stock: 0 },
      { sizeMl: 100, price: 180000, stock: 3 },
    ]);
  });

  it.each(['', '30 85000', '30 abc 5', '30 85000 5\n30 90000 2', '0 100 1'])('rejects %p', (input) =>
    expect(parse(input)).toBeNull(),
  );
});

describe('rate limiter & mutex', () => {
  it('allows up to the limit per window', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1000, () => now);
    expect(limiter.consume('u')).toBe(true);
    expect(limiter.consume('u')).toBe(true);
    expect(limiter.consume('u')).toBe(false);
    expect(limiter.consume('other')).toBe(true);
    now = 1001;
    expect(limiter.consume('u')).toBe(true);
  });

  it('serialises work per key', async () => {
    const mutex = new KeyedMutex();
    const log: string[] = [];
    const task = (name: string, ms: number) =>
      mutex.run('k', async () => {
        log.push(`${name}:start`);
        await new Promise((r) => setTimeout(r, ms));
        log.push(`${name}:end`);
      });
    await Promise.all([task('a', 30), task('b', 1)]);
    expect(log).toEqual(['a:start', 'a:end', 'b:start', 'b:end']);
    expect(mutex.isLocked('k')).toBe(false);
  });
});

describe('log redaction', () => {
  it('removes bot tokens and DB passwords', () => {
    const msg = 'request to https://api.telegram.org/bot123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw/getMe failed; postgresql://user:s3cret@db:5432/x';
    const out = redactSecrets(msg);
    expect(out).not.toContain('AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw');
    expect(out).not.toContain('s3cret');
  });

  it('serialises errors safely and idempotently', () => {
    const once = safeErrorSerializer(new Error('boom 123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw'));
    expect(once.message).toBe('boom <redacted-token>');
    expect(safeErrorSerializer(once).message).toBe('boom <redacted-token>');
  });
});

describe('environment validation', () => {
  const base = { BOT_TOKEN: '123:abc', ADMIN_TELEGRAM_IDS: '1,2', DATABASE_URL: 'postgresql://x' };

  it('applies defaults and converts numbers from strings', () => {
    const env = validateEnv({ ...base, PORT: '8080', PAGE_SIZE: '' });
    expect(env.PORT).toBe(8080);
    expect(env.PAGE_SIZE).toBe(6);
    expect(env.CURRENCY).toBe('UZS');
    expect(env.BOT_MODE).toBe('polling');
  });

  it('rejects usernames as admin IDs', () => {
    expect(() => validateEnv({ ...base, ADMIN_TELEGRAM_IDS: '@shop_admin' })).toThrow(/ADMIN_TELEGRAM_IDS/);
  });

  it('requires a strong secret in webhook mode and never echoes values', () => {
    let message = '';
    try {
      validateEnv({ ...base, BOT_MODE: 'webhook', WEBHOOK_DOMAIN: 'https://bot.example.com', WEBHOOK_SECRET: 'short' });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/WEBHOOK_SECRET/);
    expect(message).not.toContain('short');
  });
});

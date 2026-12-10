# Perfume Telegram Bot 🌸

A Telegram e-commerce bot for selling perfumes. Customers browse, add to cart and order (cash on delivery); admins manage products, categories, orders and customers — all inside Telegram, in Uzbek.

**Stack:** Node.js 22 · TypeScript · NestJS 11 · Telegraf 4 · PostgreSQL 16 · Prisma 6 · class-validator · Pino · Jest · Docker.

---

## Contents

1. [Features](#features)
2. [Quick start (local development)](#quick-start-local-development)
3. [Configuration](#configuration)
4. [Production deployment (Ubuntu VPS + Docker)](#production-deployment-ubuntu-vps--docker)
5. [Testing](#testing)
6. [Architecture](#architecture)
7. [Key design decisions](#key-design-decisions)
8. [Assumptions](#assumptions)
9. [Project structure](#project-structure)

---

## Features

### Customers (Uzbek UI)
| Menu | What it does |
|---|---|
| 🛍 Mahsulotlar | Categories → paginated products → product card (photo, brand, description, sizes, prices, stock) → add a size to the cart |
| 🔎 Qidirish | Search by name or brand (case-insensitive) |
| 🛒 Savatcham | Change quantities (➕/➖), remove lines, clear, total, checkout. Quantities above stock are refused; lines that became unavailable are flagged |
| 📦 Buyurtmalarim | Own orders only, with details and current status |
| 📞 Aloqa | Shop phone, Telegram, working hours |

**Checkout:** full name → phone (Telegram "share contact" button, only the user's *own* contact is accepted, or typed) → delivery address → optional note → full summary → ✅ confirm. Payment is cash on delivery. After confirmation the order gets a number (`PF-000042`), stock is reserved, the cart is cleared, every admin is notified, and the customer gets a confirmation.

### Admins (Telegram IDs from `ADMIN_TELEGRAM_IDS`)
`/admin` or **🔐 Admin panel** opens:

| Menu | What it does |
|---|---|
| 🆕 Yangi buyurtmalar / 📦 Buyurtmalar | Lists filtered by status, full details (items, customer, phone, address, Telegram link, status history), actions: ✅ confirm → 📞 contacted → 🚚 shipping → 📦 delivered, ❌ cancel with a reason |
| 🛍 Mahsulotlar boshqaruvi | Create (name → brand → category → description → photo upload → sizes `30 85000 10`), edit any field, photo, category, add/edit/deactivate/delete sizes (price, stock), activate/deactivate, delete (archived if ever ordered) |
| 📂 Kategoriyalar | Create, rename, activate/deactivate, view a category's products |
| 👥 Mijozlar | Customers with phone, order count, delivered spend, Telegram link |
| 📊 Statistika | Customers, orders by status, delivered sales, best sellers (only **delivered** orders count as sales) |
| ⚙️ Sozlamalar | Read-only view of runtime settings (no secrets) |

New orders are pushed to all admins with action buttons. Every status change notifies the customer exactly once.

---

## Quick start (local development)

Requirements: **Node.js 20+** (22 LTS recommended) and either Docker *or* nothing else — a bundled embedded PostgreSQL works without Docker.

```bash
npm install
cp .env.example .env            # set BOT_TOKEN and ADMIN_TELEGRAM_IDS (see below)
```

**Database — option A: Docker**
```bash
docker run -d --name perfume-pg -p 5432:5432 \
  -e POSTGRES_USER=perfume -e POSTGRES_PASSWORD=change-me -e POSTGRES_DB=perfume_bot postgres:16-alpine
# .env: DATABASE_URL=postgresql://perfume:change-me@localhost:5432/perfume_bot?schema=public
```

**Database — option B: no Docker (embedded PostgreSQL 16)**
```bash
npm run db:embedded             # keep running; prints the URLs
# .env: DATABASE_URL=postgresql://perfume:perfume@localhost:54329/perfume_dev?schema=public
```

Then:
```bash
npx prisma migrate deploy       # create tables
npm run seed                    # optional demo catalogue (idempotent)
npm run start:dev               # long polling — talk to your bot in Telegram
```

Getting the values:
- `BOT_TOKEN` — create a bot with [@BotFather](https://t.me/BotFather).
- `ADMIN_TELEGRAM_IDS` — your **numeric** Telegram ID (send any message to [@userinfobot](https://t.me/userinfobot)). Comma-separate several admins. Usernames are deliberately not accepted.

---

## Configuration

All configuration comes from environment variables, validated at startup (the app refuses to start on invalid values and never prints secret values).

| Variable | Default | Description |
|---|---|---|
| `NODE_ENV` | `development` | `development` / `production` / `test` |
| `PORT` | `3000` | HTTP port (health check + webhook) |
| `LOG_LEVEL` | `info` | Pino level |
| `BOT_TOKEN` | — | **Required.** BotFather token |
| `ADMIN_TELEGRAM_IDS` | — | **Required.** Comma-separated numeric Telegram user IDs |
| `BOT_MODE` | `polling` | `polling` (dev) or `webhook` (production) |
| `WEBHOOK_DOMAIN` | — | Webhook mode: public `https://` origin |
| `WEBHOOK_PATH` | `/telegram/webhook` | Webhook mode: path |
| `WEBHOOK_SECRET` | — | Webhook mode: 16–256 chars `[A-Za-z0-9_-]`, verified on every request |
| `DATABASE_URL` | — | **Required.** PostgreSQL URL |
| `CURRENCY` | `UZS` | ISO 4217 code |
| `CURRENCY_DECIMALS` | `0` | Minor-unit digits (UZS 0, USD 2). Prices are stored as integers in minor units |
| `SHOP_NAME`, `SHOP_CONTACT_PHONE`, `SHOP_CONTACT_USERNAME`, `SHOP_CONTACT_HOURS` | | Shown in "📞 Aloqa" |
| `TIMEZONE` | `Asia/Tashkent` | Time zone for displayed dates |
| `PAGE_SIZE` | `6` | Items per page (3–20) |
| `MAX_CART_ITEM_QUANTITY` | `20` | Max units of one size per order |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | | Used by docker compose |
| `BOT_DOMAIN` | | Host name for the bundled Caddy HTTPS proxy |

> ⚠️ Changing `CURRENCY_DECIMALS` on a live shop changes the meaning of every stored price. Decide it before going live.

---

## Production deployment (Ubuntu VPS + Docker)

Tested layout: Ubuntu 22.04/24.04, a domain pointing at the server (e.g. `bot.example.com` → VPS IP).

### 1. Install Docker
```bash
sudo apt update && sudo apt install -y ca-certificates curl
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && newgrp docker
```

### 2. Firewall
```bash
sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable
```
PostgreSQL is never published; the app listens on `127.0.0.1:3000` only.

### 3. Configure
```bash
git clone <your-repo> perfume-telegram-bot && cd perfume-telegram-bot
cp .env.example .env && chmod 600 .env
nano .env
```
Set at least:
```dotenv
NODE_ENV=production
BOT_TOKEN=...
ADMIN_TELEGRAM_IDS=123456789
BOT_MODE=webhook
BOT_DOMAIN=bot.example.com
WEBHOOK_DOMAIN=https://bot.example.com
WEBHOOK_PATH=/telegram/webhook
WEBHOOK_SECRET=<output of: openssl rand -hex 32>
POSTGRES_USER=perfume
POSTGRES_PASSWORD=<strong password, letters and digits>
POSTGRES_DB=perfume_bot
CURRENCY=KRW
```
(`DATABASE_URL` in `.env` is ignored by compose — it builds the URL to the `db` service itself.)

### 4. Start
```bash
docker compose --profile proxy up -d --build    # bot + PostgreSQL + Caddy (automatic HTTPS)
docker compose ps                               # all services should become "healthy"
docker compose logs -f app
```
On every start the container runs `prisma migrate deploy` (idempotent), then registers the webhook with the secret token. Telegram signs every webhook request with `X-Telegram-Bot-Api-Secret-Token`; requests without the right secret are rejected. Caddy exposes only `POST {WEBHOOK_PATH}` publicly.

Already have nginx/Traefik? Skip the `proxy` profile (`docker compose up -d --build`) and proxy `https://bot.example.com/telegram/webhook` → `http://127.0.0.1:3000/telegram/webhook`.

Long polling also works in production (no domain needed): set `BOT_MODE=polling` and run without the proxy profile. Run **one** instance only in polling mode.

### 5. Demo data (optional)
```bash
docker compose exec app npm run seed:prod
```

### Operations
| Task | Command |
|---|---|
| Update | `git pull && docker compose --profile proxy up -d --build` |
| Logs | `docker compose logs -f app` |
| Health | `curl -s localhost:3000/health` → `{"status":"ok"}` |
| Backup | `docker compose exec -T db pg_dump -U perfume perfume_bot \| gzip > backup-$(date +%F).sql.gz` |
| Restore | `gunzip -c backup.sql.gz \| docker compose exec -T db psql -U perfume perfume_bot` |
| psql | `docker compose exec db psql -U perfume perfume_bot` |

Schedule the backup line with `cron` and copy backups off the server.

---

## Testing

```bash
npm test                         # unit tests (no database)
npm run db:embedded              # in another terminal: local PostgreSQL 16 on :54329
TEST_DATABASE_URL=postgresql://perfume:perfume@localhost:54329/perfume_test?schema=public \
  npx prisma migrate deploy      # once, with DATABASE_URL set to the same URL
TEST_DATABASE_URL=postgresql://perfume:perfume@localhost:54329/perfume_test?schema=public \
  npm run test:all               # unit + integration + end-to-end bot flows
npm run typecheck
```
PowerShell: `$env:TEST_DATABASE_URL='postgresql://...'; npm run test:all`.
Integration suites are skipped when `TEST_DATABASE_URL` is not set. **They truncate all tables — never point them at a real database.**

What is covered (105 tests):

| Area | Where |
|---|---|
| Customer registration, admin role by Telegram ID (not username) | `test/integration/catalog-and-cart.spec.ts` |
| Admin authorization in every admin service (before any DB access) | `test/unit/admin-authorization.spec.ts` |
| Product creation/editing/validation, deactivation, archive vs delete, search | `catalog-and-cart.spec.ts` |
| Cart: add/merge/quantities/remove/totals, stock limit, per-item limit, isolation between users | `catalog-and-cart.spec.ts` |
| Checkout: snapshots, reservation, cart cleared, history, events, rollback on failure, price-change guard | `test/integration/orders.spec.ts` |
| Duplicate order prevention: repeated and **concurrent** submits | `orders.spec.ts`, `bot-flow.spec.ts` |
| Concurrent stock: 10 buyers race for 3 units → exactly 3 orders, stock 0; DB refuses negative stock | `orders.spec.ts` |
| Status transitions: lifecycle, invalid moves, non-admins, concurrent admins | `orders.spec.ts`, `test/unit/order-status.spec.ts` |
| Cancellation: reason required, stock restored exactly once (also with concurrent cancels) | `orders.spec.ts` |
| Customer order access restrictions | `orders.spec.ts`, `bot-flow.spec.ts` |
| Statistics count delivered orders only | `orders.spec.ts` |
| Whole Telegram flows (real pipeline, stubbed Telegram HTTP API): purchase, admin notification, confirm/cancel, product & category dialogues, forged contacts, crafted admin callbacks | `test/integration/bot-flow.spec.ts` |
| Money, HTML escaping, phone parsing, callback size limit, variants parser, rate limiter, log redaction, env validation | `test/unit/utils.spec.ts` |

---

## Architecture

```
Telegram ──► webhook (secret verified) / long polling
               │
               ▼
        Telegraf pipeline (src/bot)
  error boundary → private chats only → flood guard → session (PostgreSQL)
  → auth (register user, isAdmin by ID) → callback dedup + auto-answer
  → commands / menus → inline buttons → active scene (multi-step dialogue)
               │  thin handlers: parse input, call services, render views
               ▼
        Business services (src/modules)  ◄── AdminPolicy.assertAdmin(actor)
  users · categories · products · cart · orders · statistics · admin
               │  Prisma, transactions, conditional atomic updates
               ▼
          PostgreSQL 16
               ▲
  OrderEvents (after commit) ──► NotificationService ──► admins / customers
```

- **Telegram layer** (`src/bot`): handlers, scenes, keyboards, views and Uzbek texts. No business rules live here.
- **Domain layer** (`src/modules`): every rule — stock, transitions, isolation, authorization — is enforced in services, so it holds no matter which handler calls it.
- **Views** are pure functions (HTML-escaped output); **keyboards** are pure functions; **all texts** are in `src/bot/i18n`.

---

## Key design decisions

1. **Admin authorization lives in the services.** Every admin method takes an `Actor` and calls `AdminPolicy.assertAdmin()` first. The source of truth is `ADMIN_TELEGRAM_IDS` (numeric IDs, never usernames; the `role` column is informational). The Telegram layer also checks (`adminOnly`), but bypassing the UI — crafted callback data, typed menu labels — still hits the service check. Tested for every admin service method.

2. **Stock is reserved when the order is placed, released once on cancellation.** Checkout runs in one transaction and reserves each line with
   `UPDATE "ProductVariant" SET stock = stock - $q WHERE id = $id AND "isActive" AND stock >= $q`.
   PostgreSQL re-checks the `WHERE` after acquiring the row lock, so concurrent checkouts cannot oversell (verified with 10 parallel buyers for 3 units). Lines are locked in a fixed order (by variant id) to avoid deadlocks. A `CHECK (stock >= 0)` constraint backs this up.
   *Why at checkout and not at confirmation:* for cash on delivery the customer is promised the item the moment they order; reserving later would let two customers order the last bottle and one of them be cancelled. Confirmation therefore never touches stock again ("no double deduction"). Cancelling (allowed from `PENDING` and `CONFIRMED`) restores stock exactly once, guarded by `Order.stockReleased` flipped with a conditional update inside the same transaction.

3. **Duplicate orders are impossible.** Each checkout summary gets a fresh idempotency key stored in a `UNIQUE` column. Repeated or concurrent confirmations return the original order (`created: false`). On top of that: per-message callback de-duplication, per-user serialization of callbacks, the dialogue ending on success, and a checkout rate limit. The summary also stores the total shown to the customer; if prices or the cart changed meanwhile, checkout is refused (`CART_CHANGED`).

4. **Status changes use optimistic concurrency.** `UPDATE ... WHERE id = $id AND status = $expected`; the loser of a race gets `CONCURRENT_MODIFICATION`. Every change writes `OrderStatusHistory` (from, to, admin, reason) in the same transaction.

5. **Notifications run after commit** via `OrderEvents`. Telegram failures (blocked bot etc.) never roll back business operations; customers who blocked the bot are marked `isBlocked`.

6. **Snapshots in `OrderItem`**: product name, brand, size, unit price, line total. Renaming or repricing a product never changes past orders. Products and sizes that appear in orders are **archived/deactivated instead of deleted**.

7. **Money is integer minor units** (KRW = whole won) with currency code and decimals configurable. Every order stores its currency.

8. **Sessions in PostgreSQL** (`BotSession`), so a deploy/restart never loses a half-finished checkout; stale sessions are purged after 30 days.

9. **callback_data ≤ 64 bytes**, enforced by `cb()` and a unit test with worst-case UUIDs. Navigation context that would not fit ("back to which list") lives in the session.

10. **Safe output and logs.** All user/admin text is HTML-escaped (and fitted to Telegram's caption limits without cutting entities). Logs never contain message bodies or request bodies; bot tokens and DB passwords are scrubbed from every log line and error.

11. **Rate limits** (in-memory, per user): any update 30/10 s, checkout 3/min, add-to-cart 30/min, search 15/min, admin writes 60/min. For several bot replicas, move these and the callback de-duplication to Redis.

---

## Assumptions

- Uzbek **Latin** script; dates shown in `Asia/Tashkent` (configurable `TIMEZONE`).
- Phone numbers: international or local format, 7–15 digits, stored normalized (`+821012345678`).
- One price per size; no discounts, coupons, delivery fee or online payment in the MVP.
- Cancellation is allowed only from `PENDING` and `CONFIRMED` (as specified); after `CONTACTED` an order can only move forward.
- Customers cannot cancel orders themselves (status changes are admin-only); they can contact the shop via 📞 Aloqa.
- Admin "settings" are read-only in the bot; settings are environment variables by design (change `.env` and restart).
- A single bot instance. Webhook mode can scale out if the in-memory rate limiter/deduplication is moved to Redis.
- Product photos are stored as Telegram `file_id`s (no own file storage needed). A `file_id` belongs to the bot that received it — when changing the bot token, re-upload photos.

---

## Project structure

```text
perfume-telegram-bot/
├── src/
│   ├── main.ts                      # bootstrap (HTTP server, webhook mount, shutdown hooks)
│   ├── app.module.ts
│   ├── config/                      # env validation (class-validator) + typed AppConfigService
│   ├── database/                    # PrismaService
│   ├── health/                      # GET /health (DB check) for Docker
│   ├── common/
│   │   ├── errors/                  # DomainError (business rule violations)
│   │   ├── guards/                  # AdminPolicy (authorization source of truth)
│   │   ├── filters/                 # bot error boundary (errors → Uzbek messages)
│   │   └── utils/                   # html, money, pagination, rate limiter, log redaction, validation
│   ├── modules/                     # business logic (no Telegram code)
│   │   ├── users/  categories/  products/  cart/  orders/  statistics/  admin/
│   └── bot/
│       ├── bot.module.ts  bot.service.ts (lifecycle)  bot.update.ts (pipeline/routing)
│       ├── handlers/                # customer + admin handlers (thin)
│       ├── scenes/                  # multi-step dialogues: checkout, search, admin forms
│       ├── keyboards/  views/  i18n/  middleware/  services/  session/  utils/
│       └── callbacks.ts             # callback_data scheme (≤ 64 bytes)
├── prisma/  schema.prisma · migrations/ · seed.ts
├── test/    unit/ · integration/ · helpers/
├── scripts/embedded-db.mjs          # local PostgreSQL without Docker
├── deploy/Caddyfile                 # HTTPS reverse proxy (webhook path only)
├── Dockerfile · docker-compose.yml · .env.example
```

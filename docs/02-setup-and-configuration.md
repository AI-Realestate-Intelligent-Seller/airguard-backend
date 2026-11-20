# Backend — Setup & Configuration

AirGuard CRM REST API · local setup, environment variables, npm scripts
Document version: 12 November 2026

> **No secrets in this document.** Only variable *names* and what they are for are listed. Actual values (passwords, tokens, hosts, connection strings) live in `.env` on each machine and in the hosting provider's environment settings, and must never be committed or pasted into shared documents.

---

## 1. Prerequisites

| Requirement | Notes |
|---|---|
| Node.js ≥ 20 | the `engines` field enforces this |
| PostgreSQL 17 | run it locally, in Docker (`npm run db:up`), or point at a managed instance |
| Docker (optional) | only if you use the bundled `docker-compose.yml` for PostgreSQL |
| SMTP account (optional) | without it the API still runs; emails are simply logged as failed and never block a request |
| IMAP mailbox (optional) | only needed for the Email inbox (inbound email → inquiries) |

---

## 2. First run

```bash
cp .env.example .env     # then fill in the values locally — never commit .env
npm install
npm run db:up            # PostgreSQL 17 in Docker (skip if you have your own)
npm run db:migrate       # create the schema
npm run db:seed          # first admin + bookstore titles
npm run dev              # http://localhost:4000/api/v1
```

Optional demo data for QA and sales demos:

```bash
npm run db:seed:demo       # extra users, demos, tickets and subscribers
npm run db:seed:demo:undo  # remove it again
```

Health check: `GET /api/v1/health` reports API and database status.
API docs: open `/api/v1/docs` in a browser.

The first admin account is created from `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`. Change that password from the CRM immediately after the first sign-in, on every environment.

---

## 3. Environment variables

`src/config/config.js` validates the whole environment with Joi at boot. **If a required variable is missing or malformed the process refuses to start** — a misconfigured deployment fails immediately instead of failing later on a user action.

### 3.1 Runtime

| Variable | Purpose |
|---|---|
| `NODE_ENV` | `development`, `production` or `test`; switches logging and error detail |
| `PORT` | TCP port the HTTP server listens on |

### 3.2 Database

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (used by both the app and `sequelize-cli`) |
| `DATABASE_SSL` | whether to connect over SSL — required by most managed PostgreSQL providers |
| `DATABASE_LOGGING` | print generated SQL (debugging only) |

### 3.3 Authentication

| Variable | Purpose |
|---|---|
| `JWT_SECRET` | signing key for access, refresh, reset and 2FA-challenge tokens, and the hashing pepper for emailed codes. Generate a long random value per environment; rotating it signs everyone out |
| `JWT_ACCESS_EXPIRATION_MINUTES` | access token lifetime |
| `JWT_REFRESH_EXPIRATION_DAYS` | refresh token lifetime |

### 3.4 Access control for browsers

| Variable | Purpose |
|---|---|
| `CORS_ORIGINS` | comma-separated list of front-end origins allowed to call the API (the CRM and the website) |

### 3.5 First admin (seed)

| Variable | Purpose |
|---|---|
| `SEED_ADMIN_EMAIL` | email of the Super Admin created by `npm run db:seed` |
| `SEED_ADMIN_PASSWORD` | its initial password — change it after the first sign-in |

### 3.6 Outgoing email (SMTP)

| Variable | Purpose |
|---|---|
| `SMTP_HOST` | SMTP server hostname |
| `SMTP_PORT` | SMTP port |
| `SMTP_SSL` | use implicit TLS |
| `SMTP_USER` | SMTP account name |
| `SMTP_PASSWORD` | SMTP account password |
| `SMTP_FROM` | the `From` header on every outgoing email (display name + address) |

### 3.7 Links and formatting inside emails

| Variable | Purpose |
|---|---|
| `CRM_URL` | base URL of the CRM — used for "open in the CRM" links sent to staff |
| `WEBSITE_URL` | base URL of the public website — used in customer-facing emails |
| `PUBLIC_API_URL` | public base URL of this API — used for image URLs and the hosted unsubscribe page |
| `EMAIL_TIMEZONE` | timezone for dates and times printed in emails (defaults to `Asia/Karachi`) |

### 3.8 Inquiry inbox (inbound email)

| Variable | Purpose |
|---|---|
| `INBOUND_EMAIL_SECRET` | token that authorises the mailbox-check endpoint (`/public/inbound-email/poll`) |
| `INBOUND_EMAIL_ADDRESS` | address used as `Reply-To` on inquiry replies, so customer answers return to the mailbox the CRM reads; empty falls back to `IMAP_USER` |
| `INBOUND_EMAIL_INBOX` | key of the inquiry inbox that received email is filed into |

### 3.9 IMAP mailbox

| Variable | Purpose |
|---|---|
| `IMAP_HOST` | IMAP server hostname |
| `IMAP_PORT` | IMAP port |
| `IMAP_SECURE` | use TLS |
| `IMAP_USER` | mailbox account the CRM reads |
| `IMAP_PASSWORD` | mailbox password |
| `IMAP_MAILBOX` | folder to read (typically the inbox) |
| `IMAP_ATTACHMENT_MAX_MB` | largest attachment imported; larger files are listed on the message but not stored. Keep at or below 4 on Vercel, where responses are capped near 4.5 MB |
| `IMAP_POLL_MINUTES` | on a long-running server, check the mailbox every N minutes (`0` disables the internal timer and leaves polling to a scheduler) |

### 3.10 Website store orders

| Variable | Purpose |
|---|---|
| `ORDERS_WEBHOOK_SECRET` | token the website store must present to post a purchase to `/public/orders`; empty disables the endpoint |
| `ORDER_CURRENCY` | default currency for new orders |

### 3.11 Scheduled jobs

| Variable | Purpose |
|---|---|
| `CRON_SECRET` | accepted as `Authorization: Bearer …` on the mailbox-poll endpoint, which is the shape Vercel Cron sends |

---

## 4. npm scripts

| Script | What it does |
|---|---|
| `dev` | run with nodemon (reloads on change) |
| `start` | run with node (production) |
| `db:up` / `db:down` | start / stop the PostgreSQL container from `docker-compose.yml` |
| `db:migrate` | apply pending migrations |
| `db:migrate:undo` | roll back the last migration |
| `db:migrate:status` | show which migrations have run |
| `db:migration:new -- <name>` | create a new migration file |
| `db:seed` | seed the first admin and the bookstore titles (books are only inserted when the table is empty) |
| `db:seed:undo` | undo seeders |
| `db:reset` | undo all migrations, migrate, seed — **development only** |
| `db:seed:demo` / `db:seed:demo:undo` | add / remove demo data |
| `test` | Jest suites against an embedded PostgreSQL |
| `test:coverage` | the same with a coverage report |
| `format` | Prettier over `src/` and `tests/` |

---

## 5. Configuration conventions

- **One place for env access.** Nothing outside `src/config/config.js` reads `process.env`; the rest of the code imports the validated `config` object. That keeps every variable documented in one file and makes defaults explicit.
- **Features degrade instead of breaking.** Without SMTP settings the API still answers every request — emails are recorded as not sent. Without IMAP settings the Email inbox simply reports itself as unconfigured.
- **Secrets are per environment.** Development, staging and production each get their own `JWT_SECRET`, SMTP account, IMAP mailbox and webhook tokens. A value shared across environments means a compromise in one is a compromise in all.
- **`.env` is never committed.** `.env.example` carries the variable names and explanatory comments only, and is the file to update whenever a new variable is introduced.

---

## 6. Adding a new configuration value

1. Add the variable to `.env.example` with a comment explaining it (no real value).
2. Add it to the Joi schema in `src/config/config.js`, with a sensible default if the feature should stay optional.
3. Expose it on the exported `config` object under the right group (`db`, `jwt`, `smtp`, `imap`, `orders`, `urls`…).
4. Read it from `config` only.
5. Set the value in every deployed environment before the release that needs it.
6. Document it in section 3 of this document.

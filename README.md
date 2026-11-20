# AirGuard CRM — Backend

Express 5 + PostgreSQL (Sequelize) REST API. Layered like the MERN boilerplate:
`route → validation → controller → service → model`.

## Quick start

```bash
cp .env.example .env          # then set JWT_SECRET
npm install
npm run db:up                 # Postgres 17 in Docker (or point DATABASE_URL at your own)
npm run db:migrate            # create tables
npm run db:seed               # create the first admin (SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD)
npm run dev                   # http://localhost:4000/api/v1
```

Default admin: `admin@airguard.local` / `Admin@12345` — change it after first login.

## Structure

```
src/
├── index.js              # bootstrap: DB connect, listen, graceful shutdown
├── app.js                # express app: security, cors, parsers, routes, errors
├── config/
│   ├── config.js         # env vars, validated with Joi (app refuses to start if invalid)
│   ├── database.js       # Sequelize options (shared by app + sequelize-cli)
│   ├── roles.js          # roles + permissions (RBAC)
│   ├── tokens.js         # token types
│   ├── logger.js         # winston
│   └── morgan.js         # HTTP request logging
├── db/
│   ├── migrations/       # schema changes — the ONLY way the schema changes
│   └── seeders/          # seed data (admin user)
├── models/
│   ├── index.js          # Sequelize instance + model registry + associations
│   ├── plugins/          # paginate(), toJSON() (hides private fields)
│   ├── user.model.js
│   └── token.model.js
├── routes/v1/            # one router per module, registered in routes/v1/index.js
├── middlewares/          # auth (JWT + permissions), validate (Joi), error, rateLimiter
├── validations/          # Joi schemas per module
├── controllers/          # HTTP in/out only
├── services/             # business logic + DB access
└── utils/                # ApiError, catchAsync, pick
```

## API (v1)

Interactive docs (Swagger UI): **`/api/v1/docs`** — spec at `/api/v1/docs/openapi.json`.
Request bodies and parameters are generated from `src/validations`, and `src/docs/operations.js` lists every
route (summary, tag, permission). `tests/integration/docs.test.js` fails if a route is added without an entry there.

| Method | Path | Permission |
|---|---|---|
| GET | `/health` | public |
| POST | `/auth/login` · `/auth/refresh-tokens` · `/auth/logout` | public (login rate limited) |
| POST | `/auth/forgot-password` → `/auth/forgot-password/verify` → `/auth/reset-password` (email code → reset token → new password; must differ from the current one) | public (rate limited) |
| GET/PATCH | `/auth/me` · POST `/auth/change-password` | signed in |
| GET | `/meta` (departments, role colors, permission catalogue) | signed in |
| GET | `/users?search=&roleId=&status=active|inactive&department=&sortBy=firstName:asc&page=&limit=` | `users:read` |
| GET | `/users/stats` · `/users/:id` · `/users/:id/activity?scope=all|performed|received` | `users:read` |
| POST | `/users` | `users:create` |
| PATCH | `/users/:id` (profile) · `/users/:id/role` · `/users/:id/status` | `users:update` |
| POST | `/users/:id/reset-password` · `/users/:id/revoke-sessions` | `users:update` |
| DELETE | `/users/:id` | `users:delete` |
| GET | `/roles` · `/roles/:id` · `/roles/permissions` | signed in |
| POST/PATCH/DELETE | `/roles` · `/roles/:id` | `roles:manage` |
| GET | `/activity?search=&action=user.&actorId=&entityType=&from=&to=` | `activity:read` |
| GET | `/meta/staff?permission=demos:read` (owner / assignee pickers) | signed in |
| GET/POST · GET/PATCH | `/contacts` · `/contacts/:id` (customer records, used by demos & support) | `customers:*` |
| GET | `/bookings?status=open|requested|…&ownerId=me|unassigned|<id>&brand=&search=` · `/bookings/stats` · `/bookings/agenda?from=&to=` · `/bookings/:id` · `/bookings/:id/activity` | `demos:read` |
| POST | `/bookings` with `members: [{ contactId } \| { contact: {…} } \| { userId } \| { guest: { email, name } }]` (customers, staff, and team members invited by email who have no CRM account, at least one customer; the first is the main contact) — or a single `contactId` / inline `contact` | `demos:create` |
| PATCH/POST/PUT | `/bookings/:id` · `/:id/schedule` · `/:id/owner` · `/:id/transition` (`complete`, `no_show`, `cancel`, `reopen`) · PUT `/:id/members` (`notify` invites people just added). Schedule / reschedule / cancel emails go to every member with an email | `demos:update` (+ `demos:assign` to give it to someone else) |
| GET | `/support/tickets?status=open|new|…&priority=urgent,high&assigneeId=me|unassigned&category=&brand=&sortBy=priority:desc` · `/stats` · `/:id` (with conversation) · `/:id/activity` | `support:read` |
| POST | `/support/tickets` | `support:create` |
| PATCH/POST | `/support/tickets/:id` · `/:id/status` · `/:id/assignee` · `/:id/messages` (`kind`: `reply`, `note`, `customer`) | `support:update` (+ `support:assign` to give it to someone else) |
| GET | `/newsletter/stats?days=7|30|90` · `/newsletter/subscribers` · `/newsletter/subscribers/export` (CSV) | `newsletter:read` |
| POST · PATCH · DELETE | `/newsletter/subscribers` · `/subscribers/:id/status` · `/subscribers/:id` | `newsletter:create` · `:update` · `:delete` |
| GET/POST/PATCH/DELETE | `/books` · `/books/:id` · PUT `/books/order` | `books:read` · `:create` · `:update` · `:delete` |
| PATCH | `/books/:id/status` (`draft`, `published`, `archived`) | `books:publish` |
| GET/POST/PATCH/DELETE | `/products` · `/products/:id` · PUT `/products/order` (one brand) | `products:read` · `:create` · `:update` · `:delete` |
| PATCH | `/products/:id/status` (`draft`, `published`, `archived`) | `products:publish` |
| GET/PATCH | `/products/brands` · `/products/brands/:id` | `products:read` · `products:update` |
| GET/POST/PATCH/DELETE | `/deals` · `/deals/:id` · GET `/deals/stats` · `/deals/:id/activity` (without `sales:assign` only your own deals) | `sales:read` · `:create` · `:update` · `:delete` |
| POST | `/deals/:id/stage` (`lost` needs `lostReason`; reopen by moving to an open stage) · PATCH `ownerId` needs `sales:assign` | `sales:update` |
| GET/POST/PATCH/DELETE | `/leads` · `/leads/:id` · GET `/leads/stats` · POST `/leads/:id/convert` (send to sales: opens a deal at Qualified) | `leads:read` · `:create` · `:update` · `:delete` |
| GET/POST | `/notifications` (`?status=unread`, `category`, `since`) · `/notifications/unread-count` · POST `/notifications/read` (`ids` or `all`, `read: false` = unread) · POST `/notifications/delete` (`ids` or `read: true`) · GET/PATCH `/notifications/preferences` | any signed-in user, own notifications |
| GET | `/notifications/stream` — live server-sent events (`hello`, `notification`, `count`, `reconnect`); closes after `NOTIFICATION_STREAM_SECONDS` and the CRM reconnects | any signed-in user |
| POST | `/leads/import` (rows parsed from a CSV in the CRM; people with an open lead are skipped) | `leads:create` |
| GET/POST/PATCH/DELETE | `/deals/:id/proposals` · `/deals/:id/proposals/:pid` · POST `…/files` (upload, ≤ 4 MB) · GET `…/files/:fileId` · POST `…/:pid/send` · `…/:pid/cancel` (proposal: `sendAt` schedules it, none sends now, `draft: true` keeps a draft) | `sales:read` · `sales:update` |
| GET/POST/PATCH | `/inquiries/inboxes` · `/inquiries/inboxes/:idOrKey` (settings, `memberIds` team, `autoAssign`) | `inquiries:read` · `inquiries:manage` |
| GET/POST/PATCH/DELETE | `/inquiries?inbox=&status=open&assigneeId=me|unassigned&followUp=due&priority=&channel=&search=` · `/inquiries/stats?inbox=` · `/inquiries/:id` (+ `/assignee`, `/status`, `/messages`, `/activity`) | `inquiries:read` · `:create` · `:update` · `:assign` · `:delete` |
| GET/POST/PATCH/DELETE | `/orders?status=open|to_ship|in_transit|<status>&paymentStatus=due|<status>&brand=&source=&ownerId=me|unassigned&inquiryId=&bookingId=&search=` · `/orders/stats` · `/orders/:id` (items keep their `id` on edit; shipped lines can't be removed) | `orders:read` · `:create` · `:update` · `:delete` |
| POST/PATCH | `/orders/:id/status` (`confirmed` / `cancelled` can email the customer) · `/orders/:id/payment` (`amountPaid`, `paymentMethod`, `refunded`) · `/orders/:id/activity` | `orders:update` |
| POST/PATCH/DELETE | `/orders/:id/shipments` (`carrier`, `trackingNumber`, `trackingUrl` (auto for DHL/FedEx/UPS), `status`, `items: [{ orderItemId, quantity }]` default = everything not shipped, `notifyCustomer`) · `/orders/:id/shipments/:shipmentId`. The order moves to processing / shipped / delivered from its shipments | `orders:update` |
| GET/POST/PATCH/DELETE | `/articles?search=&status=draft|published|scheduled|archived&category=&tag=&featured=&authorId=` · `/articles/:id` · GET `/articles/tags` | `articles:read` · `:create` · `:update` · `:delete` |
| PATCH | `/articles/:id/status` (`published` + optional future `publishedAt` = scheduled, `draft`, `archived`) · `/articles/:id/featured` | `articles:publish` |
| POST | `/media` (multipart `file`, images up to 4 MB) · GET `/media/:id` is public | signed in |
| DELETE (all modules) | `/bookings/:id` · `/support/tickets/:id` | `<module>:delete` |

### Public endpoints for the website (`/api/v1/public`)

No auth. Forms are rate-limited (15 per 15 min per IP) and have a honeypot field named `website` that must stay empty.
Add the website's origin to `CORS_ORIGINS` if it calls these from the browser.

| Method | Path | Body / result |
|---|---|---|
| POST | `/public/demo-requests` | `firstName, lastName?, email, phone?, organization?, brand (airguard|king-hydrogen|arcane-herb), productName?, type?, preferredDate?, preferredTime?, message?` → `{ reference: "DEM-0012" }` |
| POST | `/public/support-tickets` | `firstName, lastName?, email, phone?, subject, message, category?, brand?, productName?, orderNumber?` → `{ reference: "TCK-0007" }` |
| POST | `/public/newsletter/subscribe` | `email, firstName?` — idempotent |
| POST | `/public/newsletter/unsubscribe` | `token` (from the subscriber's unsubscribe link), `reason?` |
| GET | `/public/books` · `/public/books/:slug` | published books in display order, with absolute `coverUrl` |
| GET | `/public/brands` · `/public/products?brand=` · `/public/products/:slug` | published catalog products with features, specs, price (null = on request) and absolute image URLs |

**Sales pipeline automation:** a website inquiry in an inbox with "creates deals" on (Product & sales, Partnerships & wholesale) opens a deal at New for the inquiry assignee (or the next sales rep in turn); a website demo request opens one at Demo scheduled; an imported website order wins the customer's open deal for that brand, or is recorded as a won deal. Repeats join the customer's open deal for the same brand instead of opening a second one. Sales reps (`sales:update` without `sales:assign`) are the rotation; managers are not. A website newsletter sign-up adds a lead (source newsletter) unless the person already has an open lead or deal.
| GET | `/public/inquiries/topics` | public inboxes the contact form can use: `[{ key, name, description }]` |
| POST | `/public/inquiries` | `inbox (topic key, default general), firstName, lastName?, email, phone?, organization?, subject, message, brand?, productName?, orderNumber?` → `{ reference: "INQ-0042" }`; auto-assigned round-robin |
| POST | `/public/orders?token=ORDERS_WEBHOOK_SECRET` | website store purchase → order: `externalRef` (the store's order number; same one twice returns the first order), `customer { firstName, lastName?, email, phone? }`, `items[]`, `shippingFee?`, `discountTotal?`, `taxTotal?`, `currency?`, `status? (pending|confirmed)`, `amountPaid?`, `paymentMethod?`, `shippingAddress?`, `customerNote?` |
| GET/POST | `/public/inbound-email/poll?token=INBOUND_EMAIL_SECRET` (or `Authorization: Bearer <INBOUND_EMAIL_SECRET or CRON_SECRET>`) | IMAP: read unread mail from `IMAP_USER`'s mailbox now (call it from a scheduler every few minutes) → `{ checked, created, replies, duplicates, skipped, failed, remaining }`. Managers can also run it from the CRM (`POST /inquiries/inboxes/check-email`) |
| GET/POST | `/public/proposals/send-due?token=CRON_SECRET` (or `Authorization: Bearer <CRON_SECRET>`) | Sends scheduled deal proposals that are due → `{ checked, sent, failed }`. Needed where the server doesn't stay running (Vercel); a long-running server also does it every `PROPOSAL_CHECK_SECONDS` |
| GET | `/public/articles?category=&tag=&featured=&search=&page=&limit=` · `/public/articles/:slug` | live articles (published, date passed), newest first; the detail has `content` as Markdown with absolute image URLs, plus `author`, `readingMinutes` and `seo` |

Inbound forms match customers by email (`contacts`) and create them when new. Images live in Postgres (`media_files`)
so uploads work on Vercel; `services/media.service.js` is the only place to change for object storage.

Guard rails (enforced in `services/user.service.js` and mirrored in the CRM):
- nobody can change their own role or status, or delete themselves
- only a Super Admin can manage a Super Admin account or assign the Super Admin role
- deactivating, resetting a password or changing your own password signs out every session
- Super Admin permissions are locked; built-in roles can't be renamed or deleted; roles in use can't be deleted

Every change is written to `activity_logs` (actor, description, field-level diffs, IP and browser).

## Roles (dynamic, stored in `roles`)

| Role | Purpose |
|---|---|
| Super Admin | Everything (`*`), locked |
| Operations Manager | Inquiries, sales and products in full; can add and edit users; sees roles and the activity log |
| Sales Manager | Full sales (incl. approve), assigns inquiries, sees team and activity |
| Sales Executive | Works their own leads and deals; updates inquiries |
| Customer Support | Creates and handles customer inquiries |
| Product Manager | Full product catalogue; read inquiries and sales |
| Analyst | Read-only across inquiries, sales, products and the audit log |
| Marketing & Content | Newsletter, bookstore and leads in full; reads customers and products |

Phase 2 (migration `20261112000001`) appended the new permissions to the built-in roles without removing anything:
Operations Manager gets every new module; Sales Manager gets customers + demos; Sales Executive works demos;
Customer Support works tickets; Product Manager runs the bookstore; Analyst reads everything.

Admins can tune built-in roles or create custom ones from **Roles & permissions** in the CRM.
The permission catalogue lives in `src/config/permissions.js`.

## Email

Nodemailer over SMTP (`SMTP_*` env vars). Templates are in `src/emails/`: one shared layout (`layout.js`, brand colors)
and one file per email in `templates/`. Send with `emailService.send('<template>', to, data)`; it never throws and in
tests messages are collected in `emailService.outbox` instead of being sent.

| Template | Sent when |
|---|---|
| `accountCreated` | a user account is created (never includes the password) |
| `passwordReset` | an admin resets someone's password |
| `assignedToYou` | someone else assigns you a demo or ticket |
| `demoRequestReceived` | a demo is requested on the website |
| `demoScheduled` | a demo is scheduled or rescheduled (`notifyCustomer`, on by default) |
| `demoCancelled` | a demo is cancelled (`notifyCustomer`, on by default) |
| `ticketReceived` | a website support request arrives, or staff open a ticket with `notifyCustomer: true` |
| `ticketReply` | staff reply to a customer on a ticket |
| `newsletterWelcome` | someone subscribes on the website (with one-click unsubscribe) |

Links use `CRM_URL`, `WEBSITE_URL` and `PUBLIC_API_URL` (the unsubscribe page is served by the API at
`/api/v1/public/newsletter/unsubscribe?token=…`). Dates use `EMAIL_TIMEZONE` (default `Asia/Karachi`).

## Tests

`npm test` starts a throwaway embedded PostgreSQL, migrates it and runs the Jest + Supertest suites.
It never touches the database in `.env`.

## Adding a module (e.g. leads)

(Remember to add each new route to `src/docs/operations.js` — the docs test enforces it.)

1. `npm run db:migration:new -- create-leads` → write the table in `src/db/migrations/`
2. `src/models/lead.model.js` → register it in `src/models/index.js`
3. `src/services/lead.service.js`, `src/validations/lead.validation.js`, `src/controllers/lead.controller.js` (+ export from each `index.js`)
4. `src/routes/v1/lead.route.js` → add to `defaultRoutes` in `src/routes/v1/index.js`
5. Add the module to `src/config/permissions.js` — it appears in the CRM role editor automatically

## Scripts

| Script | Does |
|---|---|
| `dev` / `start` | run with nodemon / node |
| `db:migrate`, `db:migrate:undo`, `db:migrate:status` | migrations |
| `db:migration:new -- <name>` | new migration file |
| `db:seed`, `db:seed:undo` | seeders |
| `db:seed` | admin user + the 3 Orrington books with covers (only when the books table is empty) + the product catalog: 48 SKUs from the Phase 1 workbook with the marketing site's photos (only when the products table is empty; `npx sequelize-cli db:seed --seed 20261128000001-product-catalog.js` runs just that one) |
| `db:seed:demo` / `db:seed:demo:undo` | optional demo data: 11 users (password `Demo@12345`), sample demos, tickets and 60 subscribers |
| `db:reset` | undo all, migrate, seed (dev only!) |
| `test` / `test:coverage` | Jest suites against embedded Postgres |
| `db:up` / `db:down` | start/stop the Postgres container |

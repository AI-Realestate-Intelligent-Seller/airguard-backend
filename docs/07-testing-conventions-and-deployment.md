# Backend — Testing, Conventions & Deployment

How the API is tested, the rules every module follows, and how it ships
Document version: 12 November 2026

---

## 1. Test suite

`npm test` runs Jest 30 with Supertest against a **throwaway embedded PostgreSQL**: the run starts its own database on a free port in a temporary directory, migrates it, executes the suites, then stops and deletes it. The database configured in `.env` is never touched, so running the tests cannot damage development data.

Setup files:

| File | Role |
|---|---|
| `tests/setup/env.js` | forces `NODE_ENV=test` and test-only configuration before any module loads |
| `tests/setup/globalSetup.js` | starts and migrates the embedded PostgreSQL |
| `tests/setup/globalTeardown.js` | stops it and cleans up |
| `tests/setup/setupTestDB.js` | per-suite reset so suites cannot leak state into each other |
| `tests/fixtures/user.fixture.js` | ready-made users and roles for signing in during tests |

Tests run serially (`jest -i`) because they share one database. Coverage: `npm run test:coverage` (configuration, migrations and the tests themselves are excluded).

### Coverage today

**Integration suites** (19) — `auth`, `twoFactor`, `forgotPassword`, `user`, `role`, `activity`, `avatar`, `meta`, `search`, `booking`, `support`, `newsletter`, `book`, `article`, `inquiry`, `imapInbox`, `order`, `email`, `docs`.

**Unit suites** (2) — `permissions` (the RBAC rules, including wildcards) and `inboundEmail` (parsing and normalising received email).

Each integration suite drives the real HTTP surface: sign in, call the endpoint, assert the response, then assert the database and — where relevant — `emailService.outbox`.

### The documentation test

`tests/integration/docs.test.js` compares the routers registered in `routes/v1/index.js` with the entries in `src/docs/operations.js` and **fails if a route exists without a documentation entry**. The published API reference therefore cannot silently fall behind the code.

### What to write for a new endpoint

1. The happy path.
2. Validation rejection (a bad body returns `400` with a useful message).
3. Permission rejection (a role without the permission gets `403`).
4. The side effects: the activity-log row, and the email in `outbox` if one is expected.

---

## 2. Conventions

**Layering.** `route → validation → controller → service → model`. Controllers never hold business rules; services never see `req` or `res`.

**Validation.** One Joi schema per operation in `validations/`, read by both `validate()` and the OpenAPI generator. Handlers read `req.validated` — never `req.body` directly — so every value reaching a service has been through the schema.

**Errors.** Throw `new ApiError(status, message)`. Async handlers are wrapped in `catchAsync` so nothing is left unhandled. Messages are written for the person who will read them in the CRM, not for the developer.

**Option lists.** Statuses, categories, brands, carriers and payment methods belong in `config/enums.js`, which feeds both Joi validation and `GET /meta`. A new status is one edit, and the CRM picks it up without a change.

**Permissions.** Declared in `config/permissions.js` and enforced only through `auth('module:action')` on the route.

**Activity.** Every mutating service call records an activity row with the actor, a description and field-level diffs.

**Database access.** Only services talk to models. The schema changes only through a migration, with a working `down`.

**Environment.** Only `config/config.js` reads `process.env`.

**Formatting.** Prettier (`npm run format`) with the repository's `.prettierrc.json`.

### Adding a module — the checklist

1. `npm run db:migration:new -- create-<module>` → write the table.
2. `src/models/<module>.model.js` → register it in `src/models/index.js`.
3. `src/services/<module>.service.js`, `src/validations/<module>.validation.js`, `src/controllers/<module>.controller.js` — export each from its `index.js`.
4. `src/routes/v1/<module>.route.js` → add it to `defaultRoutes` in `src/routes/v1/index.js`.
5. Add the module to `src/config/permissions.js` — it appears in the CRM role editor automatically.
6. Add every operation to `src/docs/operations.js` (the docs test enforces this).
7. Write the integration suite.
8. Where the CRM needs new option lists, add them to `config/enums.js`.

---

## 3. Local database

`docker-compose.yml` provides PostgreSQL 17:

```bash
npm run db:up      # start
npm run db:down    # stop
```

Pointing `DATABASE_URL` at a managed instance works identically — nothing in the code assumes Docker. For a clean slate in development: `npm run db:reset` (undo all migrations, migrate, seed). Never run that against a shared environment.

---

## 4. Deployment

The service is a standard Node HTTP application: install dependencies, run migrations, start the process.

```bash
npm ci
npm run db:migrate
npm start
```

Target environment: **Vercel**, per the project delivery plan (first deployment after Phase 1, then automatic deployments on code changes). Several design decisions exist specifically to make that work:

| Decision | Why it matters on a serverless host |
|---|---|
| Images stored in PostgreSQL, not on disk | there is no persistent writable filesystem |
| 4 MB upload / attachment ceiling | the platform caps request and response bodies near 4.5 MB |
| Email sends are awaited | work started after the response can be dropped |
| Mailbox polling available as an HTTP endpoint | a scheduled job replaces the in-process timer (`IMAP_POLL_MINUTES=0`) |
| `trust proxy` enabled | rate limiting needs the real client IP behind the platform's proxy |
| Config validated at boot | a missing variable fails the deployment immediately instead of at the first user action |

### Release checklist

1. `npm test` is green.
2. New environment variables are set in the target environment (see **Backend — Setup & Configuration**), and `.env.example` documents them.
3. `npm run db:migrate` has been run against that environment's database — **before** the new code serves traffic.
4. `CORS_ORIGINS` includes the CRM and website origins for that environment.
5. `GET /api/v1/health` reports the API and database as healthy.
6. `/api/v1/docs` loads and shows the new operations.
7. For inbound email: the scheduler is hitting the poll endpoint and `GET /inquiries/inboxes` reports the mailbox as configured.
8. For the website store: `ORDERS_WEBHOOK_SECRET` is set and the store posts to the right environment.

### Monitoring

- `GET /api/v1/health` — API and database status, suitable for an uptime check.
- `winston` logs application events; `morgan` logs one line per HTTP request.
- Email outcomes are logged per attempt; the mailbox poll returns a per-run summary including the unread backlog.
- The activity log is the functional audit trail — it answers "who changed this record and when" without needing server logs.

---

## 5. Known boundaries

- **Sales and Products have permissions but no endpoints yet.** `sales:*` and `products:*` exist in the catalogue and are already granted to the built-in roles; the modules themselves arrive in Phase 4, which also brings the full Customers screens on top of today's `/contacts` endpoints.
- **`order_items.product_id`** is reserved for the Phase 4 catalogue — line items currently carry their own brand, name and SKU so that order history stays correct regardless of later catalogue edits.
- **Notifications are Phase 5.** Today's notification channel is email; in-app notifications and cross-module linking are the next phase, together with end-to-end testing of the staff and website workflows.

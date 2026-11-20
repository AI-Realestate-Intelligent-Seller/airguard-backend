# Backend — Overview & Architecture

AirGuard CRM REST API · Express 5 + PostgreSQL (Sequelize) · Node.js ≥ 20
Document version: 12 November 2026

---

## 1. What this service is

The backend is the single source of truth for the AirGuard Health CRM. It serves two kinds of clients:

| Client | How it talks to the API |
|---|---|
| **CRM web app** (`crm/`) | Authenticated REST calls under `/api/v1`, Bearer access token, permissions enforced per route |
| **Public marketing website** (`frontend/`) | Unauthenticated calls under `/api/v1/public` — contact / demo / support forms, newsletter sign-up, published books and articles, website store orders |

Everything else (email delivery, inbound email import, image storage, the audit trail) happens inside this service, so the CRM and the website stay thin.

Base URL in development: `http://localhost:4000/api/v1`
Interactive API docs: `/api/v1/docs` · machine-readable spec: `/api/v1/docs/openapi.json`

---

## 2. Technology

| Concern | Choice |
|---|---|
| Runtime | Node.js ≥ 20 |
| HTTP framework | Express 5 |
| Database | PostgreSQL 17 (Sequelize 6 ORM, `sequelize-cli` migrations) |
| Validation | Joi 18 (one schema file per module) |
| Auth | JSON Web Tokens (access + refresh), bcrypt password hashing |
| Two-step verification | `otplib` (authenticator apps) + emailed codes, QR via `qrcode` |
| Email out | Nodemailer over SMTP |
| Email in | `imapflow` + `mailparser` (reads a real mailbox) |
| Uploads | `multer` in memory → stored as bytes in PostgreSQL |
| Security / infra | `helmet`, `cors`, `compression`, `express-rate-limit`, `winston` + `morgan` logging |
| Tests | Jest 30 + Supertest against an embedded PostgreSQL |

---

## 3. Layering

Every module follows the same path, and each layer only talks to the next one:

```
HTTP request
   │
   ▼
route            routes/v1/<module>.route.js     URL shape, auth() guard, validate() guard
   │
   ▼
validation       validations/<module>.validation.js   Joi schema for params / query / body
   │
   ▼
controller       controllers/<module>.controller.js   HTTP in / out only, no business rules
   │
   ▼
service          services/<module>.service.js    business rules, DB access, emails, activity log
   │
   ▼
model            models/<module>.model.js        Sequelize model + associations
   │
   ▼
PostgreSQL
```

Rules that keep this honest:

- **Controllers never contain business logic.** They read `req.validated` / `req.user`, call one service function and send the result.
- **Services never touch `req` or `res`.** They receive plain arguments plus a `ctx` object (actor, IP, user agent) used for the activity log.
- **The schema only ever changes through a migration.** Models are never auto-synced.
- **Validation is declared once.** The same Joi schemas feed both request validation and the generated OpenAPI spec, so the published docs cannot drift from what the API enforces.

---

## 4. Folder map

```
src/
├── index.js              bootstrap: connect to the DB, listen, graceful shutdown
├── app.js                express app: logging, helmet, CORS, parsers, gzip, routes, errors
├── config/
│   ├── config.js         all env vars, validated with Joi (the app refuses to start if invalid)
│   ├── database.js       Sequelize options, shared by the app and sequelize-cli
│   ├── permissions.js    the permission catalogue — single source of truth for RBAC
│   ├── roles.js          built-in role slugs, their display order, role colours
│   ├── enums.js          every fixed option list (statuses, brands, carriers, categories…)
│   ├── departments.js    department list for user profiles
│   ├── activity.js       activity action names and entity types
│   ├── tokens.js         token types (access, refresh, reset, 2FA challenge)
│   ├── logger.js         winston logger
│   └── morgan.js         HTTP request logging
├── db/
│   ├── migrations/       17 migrations — the only way the schema changes
│   ├── seeders/          production-safe seed data (first admin, bookstore titles)
│   └── demo-seeders/     optional demo data for sales demos and QA
├── models/
│   ├── index.js          Sequelize instance, model registry, association wiring
│   ├── plugins/          paginate() and toJSON() (hides private fields)
│   └── *.model.js        24 models
├── routes/v1/
│   ├── index.js          registers every module router
│   └── *.route.js        18 module routers
├── middlewares/
│   ├── auth.js           Bearer token + permission check
│   ├── validate.js       Joi validation → req.validated
│   ├── error.js          error converter + handler (uniform error body)
│   ├── rateLimiter.js    login and public-form limits
│   ├── upload.js         single-image multipart handling
│   └── publicForm.js     honeypot spam guard for website forms
├── validations/          Joi schemas per module
├── controllers/          HTTP in / out per module
├── services/             business logic per module (+ email, token, search, staff, media)
├── emails/
│   ├── layout.js         shared brand layout
│   ├── format.js         date / money helpers
│   ├── pages.js          hosted pages (unsubscribe confirmation)
│   └── templates/        17 email templates
├── docs/
│   ├── openapi.js        builds the OpenAPI document
│   ├── operations.js     every operation (path, method, tag, summary, permission)
│   └── joiToSchema.js    Joi → JSON Schema conversion
└── utils/                ApiError, catchAsync, pick, secretBox, inboundEmail helpers
```

---

## 5. Request lifecycle

1. **Logging** — `morgan` writes a line per request (skipped in tests).
2. **`trust proxy`** is on, so the real client IP is used behind a load balancer (correct rate limiting).
3. **`helmet()`** sets security headers.
4. **CORS** allows only the origins listed in `CORS_ORIGINS`, with credentials, for `GET POST PUT PATCH DELETE OPTIONS`.
5. **Body parsing** — JSON and urlencoded, both capped at 1 MB.
6. **`compression()`** gzips responses.
7. **Routes** — everything is mounted under `/api/v1`.
8. **404** — unknown paths become an `ApiError`.
9. **Error pipeline** — `errorConverter` normalises anything thrown (including Sequelize errors) into an `ApiError`; `errorHandler` sends one consistent shape.

The bare domain (`/`) answers with `{ name: 'AirGuard CRM API', version: 'v1', health: '/api/v1/health' }` instead of a 404, which makes uptime checks and manual smoke tests easy.

---

## 6. Modules registered under `/api/v1`

| Path | Module | Phase |
|---|---|---|
| `/health` | API + database status | 0 |
| `/auth` | sign-in, tokens, profile, password, two-step verification | 1 |
| `/meta` | option lists, permission catalogue, staff pickers | 1 |
| `/users` | team members | 1 |
| `/roles` | roles and permissions | 1 |
| `/activity` | audit trail | 1 |
| `/contacts` | customer records (full Customers screens arrive in Phase 4) | 1–2 |
| `/bookings` | demo bookings and their members | 2 |
| `/support/tickets` | customer support tickets and conversations | 2 |
| `/newsletter` | subscribers, growth stats, CSV export | 2 |
| `/books` | bookstore catalogue | 2 |
| `/articles` | news / guides with Markdown content and scheduling | 3 |
| `/inquiries` | inquiry inboxes, inquiries, conversations, attachments | 3 |
| `/orders` | orders, items, payments, shipments and tracking | 3 |
| `/media` | image upload and public image serving | 2–3 |
| `/public` | everything the marketing website calls without a token | 2–3 |
| `/search` | global search for the CRM command palette | 2 |
| `/docs` | Swagger UI and the OpenAPI document | 2 |

---

## 7. Cross-cutting behaviour

**Audit trail.** Services write to `activity_logs` on every meaningful change: who did it, a human-readable description, field-level before/after diffs, the entity it happened to, plus IP and browser. Module detail screens read it back through `/<module>/:id/activity`.

**Option lists.** Statuses, brands, categories, carriers, payment methods and the permission catalogue all live in `config/enums.js` and `config/permissions.js` and are published through `GET /meta`. The CRM renders its pickers and badges from that response, so adding an option is a one-file change on the server.

**Pagination.** The `paginate()` model plugin gives every list endpoint `page`, `limit`, `sortBy` and a consistent envelope.

**Numbering.** Bookings, tickets, inquiries and orders each carry an auto-incrementing `number` that is shown to people as a reference (`DEM-0012`, `TCK-0007`, `INQ-0042`, order numbers), while all internal identifiers are UUIDs.

**Images.** Uploads are validated by magic bytes, not by the browser-sent content type, and stored in `media_files` in PostgreSQL so the service runs on hosts without a writable disk. Swapping to object storage later means changing `services/media.service.js` only — every caller just keeps a media id and renders `/api/v1/media/:id`.

---

## 8. Related documents

- **Backend — Setup & Configuration** — environment variables, scripts, local database
- **Backend — API Reference** — every endpoint with its permission
- **Backend — Data Model** — tables, columns, relations, migrations
- **Backend — Authentication, Roles & Permissions** — tokens, 2FA, RBAC, guard rails
- **Backend — Email & Inbound Mail** — outgoing templates, IMAP import
- **Backend — Testing, Conventions & Deployment**

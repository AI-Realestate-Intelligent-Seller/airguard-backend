# Backend — API Reference

AirGuard CRM REST API · version `v1` · base path `/api/v1`
Document version: 12 November 2026

---

## 1. How to read this document

- **Auth column** — `public` = no token; `signed in` = any authenticated user; `module:action` = that permission is required (a role holding `module:*` or `*` also passes).
- Every authenticated call sends `Authorization: Bearer <access token>`.
- List endpoints accept `page`, `limit` and `sortBy` (`field:asc` / `field:desc`) and return a paginated envelope.
- Request bodies are validated by Joi; a failure returns `400` with the field-level message.
- The live, always-current version of this reference is the Swagger UI at **`/api/v1/docs`** (spec at `/api/v1/docs/openapi.json`). It is generated from the same validation schemas the API enforces, and an integration test fails the build if a route is added without a documentation entry.

Error shape:

```json
{ "code": 400, "message": "Human-readable explanation" }
```

Common statuses: `400` validation · `401` not signed in / bad token · `403` missing permission · `404` not found · `409` conflict (duplicate email, in-use role) · `429` rate limited.

---

## 2. System

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | public | API and database status |
| GET | `/search` | signed in | global search across records you can read (CRM ⌘K palette) |
| GET | `/meta` | signed in | option lists (statuses, brands, categories, carriers, payment methods), departments, role colours, permission catalogue, default order currency |
| GET | `/meta/staff?permission=demos:read` | signed in | active staff for owner / assignee pickers, filtered by a permission |

---

## 3. Authentication & profile

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/login` | public (rate limited) | sign in; returns tokens, or a 2FA challenge when two-step verification is on |
| POST | `/auth/login/verify` | public | second sign-in step: verify the 2FA code |
| POST | `/auth/login/send-code` | public | email a sign-in code for a 2FA challenge (resend, or use email instead of the app) |
| POST | `/auth/refresh-tokens` | public | rotate the access + refresh token pair |
| POST | `/auth/logout` | public | sign out (revokes the refresh token) |
| POST | `/auth/forgot-password` | public (rate limited) | email a 6-digit reset code; the answer is identical whether or not the account exists |
| POST | `/auth/forgot-password/verify` | public | exchange the emailed code for a short-lived reset token |
| POST | `/auth/reset-password` | public | set a new password with the reset token; it must differ from the current one and signs out every session |
| GET | `/auth/me` | signed in | the signed-in user with role and effective permissions |
| PATCH | `/auth/me` | signed in | update my own profile fields |
| PUT | `/auth/me/avatar` | signed in | upload my profile picture (multipart `file`) |
| DELETE | `/auth/me/avatar` | signed in | remove my profile picture |
| POST | `/auth/change-password` | signed in | change my password; must differ from the current one and signs out other sessions |

### Two-step verification

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/auth/2fa` | signed in | my two-step verification status and enabled methods |
| POST | `/auth/2fa/totp/setup` | signed in | start authenticator-app setup (returns secret + QR code) |
| POST | `/auth/2fa/totp/confirm` | signed in | confirm the authenticator app with its first code |
| POST | `/auth/2fa/email/send-code` | signed in | email a code to turn on email codes |
| POST | `/auth/2fa/email/confirm` | signed in | confirm email codes |
| POST | `/auth/2fa/:method/disable` | signed in | turn a method off (requires the current password) |

---

## 4. Users

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/users` | `users:read` | list team members — filters: `search`, `roleId`, `status=active\|inactive`, `department`, `sortBy` |
| GET | `/users/stats` | `users:read` | team counts |
| GET | `/users/:userId` | `users:read` | user details |
| GET | `/users/:userId/activity?scope=all\|performed\|received` | `users:read` | that user's activity |
| POST | `/users` | `users:create` | create a team member (sends the account-created email; never includes a password) |
| PATCH | `/users/:userId` | `users:update` | update profile fields |
| PATCH | `/users/:userId/role` | `users:update` | change role |
| PATCH | `/users/:userId/status` | `users:update` | activate / deactivate |
| POST | `/users/:userId/reset-password` | `users:update` | set a new password (signs them out everywhere) |
| POST | `/users/:userId/reset-2fa` | `users:update` | turn off their two-step verification (lost phone) |
| POST | `/users/:userId/revoke-sessions` | `users:update` | sign them out everywhere |
| DELETE | `/users/:userId` | `users:delete` | delete a user |

---

## 5. Roles & activity

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/roles` | signed in | list roles with user counts |
| GET | `/roles/permissions` | signed in | the permission catalogue |
| GET | `/roles/:roleId` | signed in | role details |
| POST | `/roles` | `roles:manage` | create a custom role |
| PATCH | `/roles/:roleId` | `roles:manage` | update a role |
| DELETE | `/roles/:roleId` | `roles:manage` | delete a custom role (blocked while users hold it) |
| GET | `/activity` | `activity:read` | audit trail — filters: `search`, `action`, `actorId`, `entityType`, `from`, `to` |

---

## 6. Customers (contacts)

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/contacts` | `customers:read` | search contacts |
| POST | `/contacts` | `customers:create` | create a contact |
| GET | `/contacts/:contactId` | `customers:read` | contact with related record counts |
| PATCH | `/contacts/:contactId` | `customers:update` | update a contact |

Contacts are matched by email across every inbound channel, so a website form, an email and a staff-entered record resolve to one customer. The full Customers screens arrive in Phase 4; demos, support, inquiries and orders use these endpoints today.

---

## 7. Demo bookings

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/bookings` | `demos:read` | list demos — filters: `status`, `ownerId=me\|unassigned\|<id>`, `brand`, `search` |
| GET | `/bookings/stats` | `demos:read` | demo KPIs |
| GET | `/bookings/agenda?from=&to=` | `demos:read` | scheduled demos in a date range (week agenda) |
| GET | `/bookings/:bookingId` | `demos:read` | demo details with members |
| GET | `/bookings/:bookingId/activity` | `demos:read` | history |
| POST | `/bookings` | `demos:create` | log a demo |
| PATCH | `/bookings/:bookingId` | `demos:update` | update details |
| POST | `/bookings/:bookingId/schedule` | `demos:update` | schedule / reschedule — emails the customer unless `notifyCustomer=false` |
| PUT | `/bookings/:bookingId/members` | `demos:update` | replace the member list; newly added people receive the invite |
| PATCH | `/bookings/:bookingId/owner` | `demos:update` (+ `demos:assign` for someone else) | assign an owner |
| POST | `/bookings/:bookingId/transition` | `demos:update` | `complete` · `no_show` · `cancel` · `reopen` |
| DELETE | `/bookings/:bookingId` | `demos:delete` | delete a demo |

**Members.** `members: [{ contactId } | { contact: {…} } | { userId } | { guest: { email, name } }]` mixes customers, CRM staff and outside guests invited by email who have no CRM account. At least one customer is required and the first one is the main contact. A single `contactId` or inline `contact` is also accepted. Schedule, reschedule and cancellation emails go to every member who has an email address.

**Lifecycle.** `requested → scheduled → completed | no_show | cancelled` (reopen returns a closed demo to the queue).

---

## 8. Customer support

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/support/tickets` | `support:read` | ticket queue — filters: `status`, `priority` (comma-separated), `assigneeId=me\|unassigned`, `category`, `brand`, `sortBy=priority:desc` |
| GET | `/support/tickets/stats` | `support:read` | support KPIs |
| GET | `/support/tickets/:ticketId` | `support:read` | ticket with its conversation |
| GET | `/support/tickets/:ticketId/activity` | `support:read` | history |
| POST | `/support/tickets` | `support:create` | open a ticket (optionally emails the customer) |
| PATCH | `/support/tickets/:ticketId` | `support:update` | update subject / product / priority / category |
| PATCH | `/support/tickets/:ticketId/status` | `support:update` | change status |
| PATCH | `/support/tickets/:ticketId/assignee` | `support:update` (+ `support:assign` for someone else) | assign |
| POST | `/support/tickets/:ticketId/messages` | `support:update` | add a message — `kind`: `reply` (emailed to the customer), `note` (internal), `customer` (log what they said) |
| DELETE | `/support/tickets/:ticketId` | `support:delete` | delete a ticket |

**Statuses.** `new → open → pending (waiting on customer) → resolved → closed`. **Priorities.** `low`, `normal`, `high`, `urgent`.

---

## 9. Inquiry inbox

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/inquiries/inboxes` | `inquiries:read` | inboxes with their teams, live counts and inbound-email status |
| POST | `/inquiries/inboxes` | `inquiries:manage` | create an inbox |
| PATCH | `/inquiries/inboxes/:inboxId` | `inquiries:manage` | inbox settings, team (`memberIds`) and auto-assign |
| POST | `/inquiries/inboxes/check-email` | `inquiries:manage` | check the IMAP mailbox now → `{ checked, created, replies, duplicates, skipped, failed, remaining }` |
| GET | `/inquiries` | `inquiries:read` | list inquiries — filters: `inbox` (key), `status`, `assigneeId=me\|unassigned`, `followUp=due`, `priority`, `channel`, `search` |
| GET | `/inquiries/stats?inbox=` | `inquiries:read` | KPIs for one inbox or all |
| GET | `/inquiries/:inquiryId` | `inquiries:read` | inquiry with its conversation |
| GET | `/inquiries/:inquiryId/attachments/:attachmentId` | `inquiries:read` | download a file received by email (always served as an attachment) |
| GET | `/inquiries/:inquiryId/activity` | `inquiries:read` | history |
| POST | `/inquiries` | `inquiries:create` | log an inquiry (`assigneeId: "auto"` uses the inbox team rotation) |
| PATCH | `/inquiries/:inquiryId` | `inquiries:update` | update details, set a follow-up date, or move it to another inbox |
| PATCH | `/inquiries/:inquiryId/status` | `inquiries:update` | change status |
| PATCH | `/inquiries/:inquiryId/assignee` | `inquiries:update` (+ `inquiries:assign` for someone else) | assign |
| POST | `/inquiries/:inquiryId/messages` | `inquiries:update` | reply (emailed, optional cc / bcc), internal note, or logged customer message |
| DELETE | `/inquiries/:inquiryId` | `inquiries:delete` | delete an inquiry |

**Statuses.** `new`, `open`, `pending`, `resolved`, `closed`, `spam`. **Channels.** website form, email, phone, WhatsApp, social, in person, staff-entered.

---

## 10. Orders & deliveries

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/orders` | `orders:read` | list orders — filters: `status` (plus the groups `open`, `to_ship`, `in_transit`), `paymentStatus` (plus `due`), `brand`, `source`, `ownerId=me\|unassigned`, `inquiryId`, `bookingId`, `search` |
| GET | `/orders/stats` | `orders:read` | KPIs: to confirm, to ship, in transit, delivered (30 days), payment due, revenue this month |
| GET | `/orders/:orderId` | `orders:read` | order with items, shipments and a fulfilment summary |
| GET | `/orders/:orderId/activity` | `orders:read` | history |
| POST | `/orders` | `orders:create` | record an order (customer, items, payment, shipping address; `inquiryId` / `bookingId` record where it came from) |
| PATCH | `/orders/:orderId` | `orders:update` | update items (existing lines keep their `id`), money, address, notes or owner |
| POST | `/orders/:orderId/status` | `orders:update` | change status; `confirmed` and `cancelled` can email the customer |
| PATCH | `/orders/:orderId/payment` | `orders:update` | record `amountPaid`, `paymentMethod` or a refund |
| POST | `/orders/:orderId/shipments` | `orders:update` | add a shipment with tracking |
| PATCH | `/orders/:orderId/shipments/:shipmentId` | `orders:update` | update tracking or shipment status |
| DELETE | `/orders/:orderId/shipments/:shipmentId` | `orders:update` | remove a shipment |
| DELETE | `/orders/:orderId` | `orders:delete` | delete an order |

**Status flow.** `pending → confirmed → processing → shipped → delivered`, with `cancelled` and `returned` to the side. Allowed manual transitions are published in `GET /meta` (`orderTransitions`); shipments also move the order automatically (part-shipped → processing, all shipped → shipped, all delivered → delivered).

**Shipments.** `carrier`, `trackingNumber`, `trackingUrl` (filled in automatically for carriers with a stable public tracking page, e.g. UPS, FedEx, DHL), `status`, `items: [{ orderItemId, quantity }]` (defaults to everything not yet shipped) and `notifyCustomer`. Shipped lines cannot be removed from the order.

**Payments.** `unpaid`, `partially_paid`, `paid`, `refunded`; methods include cash on delivery, bank transfer, card, online checkout and cheque.

---

## 11. Articles

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/articles` | `articles:read` | list with counts — filters: `search`, `status=draft\|published\|scheduled\|archived`, `category`, `tag` |
| GET | `/articles/tags` | `articles:read` | tags in use, most used first |
| GET | `/articles/:articleId` | `articles:read` | article with its Markdown content |
| GET | `/articles/:articleId/activity` | `articles:read` | history |
| POST | `/articles` | `articles:create` | start an article as a draft |
| PATCH | `/articles/:articleId` | `articles:update` | update an article |
| PATCH | `/articles/:articleId/status` | `articles:publish` | publish now, schedule with a future `publishedAt`, unpublish, or archive |

| DELETE | `/articles/:articleId` | `articles:delete` | delete (must be unpublished first) |

`status=scheduled` lists published articles whose publish date is still in the future — they appear on the website only once that date passes.

---

## 12. Bookstore & media

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/books` | `books:read` | list books with counts |
| GET | `/books/:bookId` | `books:read` | book details |
| GET | `/books/:bookId/activity` | `books:read` | history |
| POST | `/books` | `books:create` | add a book (draft) |
| PATCH | `/books/:bookId` | `books:update` | update a book |
| PUT | `/books/order` | `books:update` | save the display order |
| PATCH | `/books/:bookId/status` | `books:publish` | publish / unpublish / archive |
| DELETE | `/books/:bookId` | `books:delete` | delete (must be unpublished first) |
| POST | `/media` | signed in | upload an image — multipart `file`, JPG/PNG/WebP/AVIF/GIF, ≤ 4 MB |
| GET | `/media/:mediaId` | public | serve an image (cached) |

---

## 13. Newsletter

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/newsletter/stats?days=7\|30\|90` | `newsletter:read` | totals and daily growth |
| GET | `/newsletter/subscribers` | `newsletter:read` | list subscribers |
| GET | `/newsletter/subscribers/export` | `newsletter:read` | CSV export |
| POST | `/newsletter/subscribers` | `newsletter:create` | add a subscriber |
| PATCH | `/newsletter/subscribers/:subscriberId` | `newsletter:update` | update a subscriber |
| PATCH | `/newsletter/subscribers/:subscriberId/status` | `newsletter:update` | unsubscribe / resubscribe |
| DELETE | `/newsletter/subscribers/:subscriberId` | `newsletter:delete` | erase permanently |

---

## 14. Public endpoints for the website (`/api/v1/public`)

No authentication. Form endpoints are rate limited (15 submissions per 15 minutes per IP) and carry a honeypot field named `website` that must stay empty — a bot that fills it gets a normal-looking success response and nothing is saved. Add the website's origin to `CORS_ORIGINS` when these are called from a browser.

| Method | Path | Body / result |
|---|---|---|
| POST | `/public/demo-requests` | `firstName, lastName?, email, phone?, organization?, brand (airguard\|king-hydrogen\|arcane-herb), productName?, type?, preferredDate?, preferredTime?, message?` → `{ reference: "DEM-0012" }` |
| POST | `/public/support-tickets` | `firstName, lastName?, email, phone?, subject, message, category?, brand?, productName?, orderNumber?` → `{ reference: "TCK-0007" }` |
| GET | `/public/inquiries/topics` | public inboxes the contact form may use: `[{ key, name, description }]` |
| POST | `/public/inquiries` | `inbox (topic key, default general), firstName, lastName?, email, phone?, organization?, subject, message, brand?, productName?, orderNumber?` → `{ reference: "INQ-0042" }`; auto-assigned round-robin across the inbox team |
| POST | `/public/newsletter/subscribe` | `email, firstName?` — idempotent |
| POST | `/public/newsletter/unsubscribe` | `token` from the subscriber's unsubscribe link, `reason?` |
| GET | `/public/newsletter/unsubscribe` | hosted unsubscribe confirmation page (HTML, linked from emails) |
| POST | `/public/newsletter/unsubscribe/one-click` | one-click unsubscribe (RFC 8058) |
| GET | `/public/books` · `/public/books/:slug` | published books in display order, with absolute `coverUrl` |
| GET | `/public/articles` | live articles (published and dated in the past), newest first — filters: `category`, `tag`, `search`, `page`, `limit` |
| GET | `/public/articles/:slug` | one live article: Markdown `content` with absolute image URLs, plus `readingMinutes` and `seo` |
| POST | `/public/orders?token=…` | website store purchase → order. Requires the orders webhook token. `externalRef` (the store's own order number — posting it twice returns the first order), `customer { firstName, lastName?, email, phone? }`, `items[]`, `shippingFee?`, `discountTotal?`, `taxTotal?`, `currency?`, `status? (pending\|confirmed)`, `amountPaid?`, `paymentMethod?`, `shippingAddress?`, `customerNote?` |
| GET/POST | `/public/inbound-email/poll?token=…` | read unread mail from the IMAP mailbox now and file it as inquiries → `{ checked, created, replies, duplicates, skipped, failed, remaining }`. Also accepts `Authorization: Bearer <inbound email or cron secret>`, which is the shape Vercel Cron sends |

Inbound forms match customers by email and create the contact when it is new, so website submissions and CRM records stay on one customer timeline.

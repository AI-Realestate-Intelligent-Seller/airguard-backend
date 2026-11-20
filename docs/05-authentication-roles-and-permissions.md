# Backend — Authentication, Roles & Permissions

Sign-in, tokens, two-step verification, RBAC and the safety rules around accounts
Document version: 12 November 2026

---

## 1. Sign-in

```
POST /auth/login  { email, password }
        │
        ├── no two-step verification  →  { user, tokens: { access, refresh } }
        │
        └── two-step verification on  →  { challenge: { token, methods, sentTo? } }
                     │
                     ▼
            POST /auth/login/verify  { challengeToken, method, code }
                     │
                     ▼
                { user, tokens: { access, refresh } }
```

- Passwords are hashed with bcrypt and are never returned by any endpoint.
- Login is rate limited per IP, so password guessing is throttled at the edge.
- Deactivated accounts cannot sign in, and an account deactivated mid-session is rejected on its next request.
- `POST /auth/login/send-code` re-sends an email code, or switches a challenge from the authenticator app to email.
- The challenge token is short lived (10 minutes) and is only good for finishing that one sign-in.

### Tokens

| Token | Lifetime | Carries |
|---|---|---|
| Access | `JWT_ACCESS_EXPIRATION_MINUTES` | user id + token type; sent as `Authorization: Bearer …` on every call |
| Refresh | `JWT_REFRESH_EXPIRATION_DAYS` | stored in `tokens` so it can be revoked |

`POST /auth/refresh-tokens` rotates the pair: the old refresh token is consumed and a new access + refresh pair is issued. `POST /auth/logout` revokes the refresh token. The CRM does this transparently — one 401 triggers a refresh and the original request is retried.

Permissions are **not** read from the token. Every request loads the user with their role, so a role change, a permission change or a deactivation takes effect on the next request rather than when the token expires.

---

## 2. Two-step verification

Two independent methods, either or both:

| Method | How it works |
|---|---|
| **Authenticator app (TOTP)** | `POST /auth/2fa/totp/setup` returns a secret and a QR code; `…/totp/confirm` activates it with the first valid code. The secret is encrypted at rest and never returned again. A used time step is recorded, so the same code cannot be replayed. |
| **Email codes** | `POST /auth/2fa/email/send-code` emails a 6-digit code; `…/email/confirm` activates the method. |

Code rules: 10-minute lifetime, at most 5 attempts, a 30-second resend cooldown, single use. Only a SHA-256 hash of the code (peppered with the JWT secret) is stored — the code itself never touches the database.

Turning a method off requires the current password (`POST /auth/2fa/:method/disable`). An admin with `users:update` can clear someone's two-step verification with `POST /users/:id/reset-2fa` for a lost phone; the action is written to the audit trail.

---

## 3. Password management

| Flow | Endpoint(s) | Behaviour |
|---|---|---|
| Change my password | `POST /auth/change-password` | requires the current password; the new one must differ; signs out other sessions |
| Forgot password | `POST /auth/forgot-password` → `…/verify` → `POST /auth/reset-password` | emails a 6-digit code, exchanges it for a short-lived reset token, then sets the new password. The new password must differ from the current one and every session is signed out |
| Admin reset | `POST /users/:id/reset-password` | sets a new password and signs that user out everywhere; they receive the password-reset email |

The forgot-password endpoint answers identically whether or not the account exists, so it cannot be used to discover who works at the company. It is rate limited.

---

## 4. Permissions (RBAC)

A permission is a string `module:action`. A role holds a list of them.

```
users:read        one action
users:*           every action of one module
*                 everything (Super Admin only)
```

`src/config/permissions.js` is the single source of truth: it lists every module, its actions and its description. The role editor in the CRM renders itself from that catalogue, so adding a module there is enough to make its permissions assignable.

### Modules and actions

| Module | Actions | Covers |
|---|---|---|
| `dashboard` | read | overview metrics and widgets |
| `inquiries` | read, create, update, delete, assign, manage | inquiries in every inbox; `manage` = inbox settings and teams |
| `sales` | read, create, update, delete, approve | leads, deals and quotes (Phase 4) |
| `orders` | read, create, update, delete | orders, items, payments, shipments, tracking |
| `products` | read, create, update, delete | catalogue, pricing and stock (Phase 4) |
| `customers` | read, create, update, delete | contacts and their organizations |
| `demos` | read, create, update, delete, assign | demo bookings and their schedule |
| `support` | read, create, update, delete, assign | support tickets and conversations |
| `newsletter` | read, create, update, delete | subscribers, sign-ups, unsubscribes |
| `articles` | read, create, update, delete, publish | website news, guides and posts |
| `books` | read, create, update, delete, publish | bookstore and its public listings |
| `users` | read, create, update, delete | team members and their access |
| `roles` | read, manage | define what each role can do |
| `activity` | read | the audit trail |
| `settings` | manage | workspace-wide configuration |

`assign` is deliberately separate from `update`: a sales executive may work and update their own records but not hand them to someone else.

### How a route is guarded

```js
router.get('/',       auth('orders:read'),   validate(v.getOrders),  c.getOrders);
router.post('/',      auth('orders:create'), validate(v.createOrder), c.createOrder);
router.get('/me',     auth(),                c.me);                  // any signed-in user
router.get('/health', c.health);                                      // public
```

`auth(...)` requires **all** listed permissions, checks the wildcard rules, loads the user with their role, rejects inactive accounts, and records "last seen" at most once a minute.

---

## 5. Built-in roles

Created by migration and marked `is_system`: they can be re-tuned from the CRM but never renamed or deleted.

| Role | Purpose |
|---|---|
| **Super Admin** | everything (`*`); the permission list is locked |
| **Operations Manager** | inquiries, sales and products in full; can add and edit users; sees roles and the activity log |
| **Sales Manager** | full sales including approve; assigns inquiries; sees the team and the activity log |
| **Sales Executive** | works their own leads and deals; updates inquiries |
| **Customer Support** | creates and handles customer inquiries and tickets |
| **Product Manager** | the full product catalogue; reads inquiries and sales |
| **Analyst** | read-only across inquiries, sales, products and the audit log |
| **Marketing & Content** | newsletter and bookstore in full; reads customers and products |

New modules are **appended** to built-in roles by migration, never replacing what an admin has already configured. Phase 2's migration, for example, gave the Operations Manager every new module, the Sales Manager customers and demos, Customer Support the ticket queue, the Product Manager the bookstore, and the Analyst read access across the board — without clearing any existing permission.

Admins create any number of custom roles from **Roles & permissions** in the CRM.

---

## 6. Account guard rails

Enforced in `services/user.service.js` and mirrored in the CRM so the UI never offers a blocked action:

- Nobody can change their **own** role or status, or delete themselves.
- Only a Super Admin can manage a Super Admin account or grant the Super Admin role.
- Deactivating an account, resetting its password, or changing your own password **signs out every session** for that user.
- Super Admin permissions are locked.
- Built-in roles cannot be renamed or deleted.
- A role that is still assigned to someone cannot be deleted.
- Email addresses are unique and normalised to lower case.

---

## 7. Transport and request-level security

| Control | Detail |
|---|---|
| Security headers | `helmet()` on every response |
| CORS | only the origins in `CORS_ORIGINS`, with credentials |
| Body size | JSON and form bodies capped at 1 MB |
| Client IP | `trust proxy` is on, so rate limiting sees the real IP behind a load balancer |
| Login rate limit | per IP, 15-minute window |
| Public form rate limit | 15 submissions per 15 minutes per IP |
| Honeypot | public forms carry a hidden `website` field; a filled one returns a normal-looking success and saves nothing |
| Webhook tokens | the store-order and mailbox-poll endpoints require their own secret, passed as a query token or a Bearer header |
| Upload validation | images are identified by magic bytes, not the browser-declared type, and capped at 4 MB |
| Secrets at rest | TOTP secrets encrypted, verification codes hashed with a pepper, passwords bcrypt-hashed |
| Private fields | the model `toJSON()` plugin strips password hashes, TOTP secrets and binary blobs from every response |

---

## 8. Audit trail

Every state change writes an `activity_logs` row: the actor (with their name denormalised so history survives a user deletion), the action name, the entity it happened to, a human-readable description, field-level before/after values in JSONB, and the request's IP and browser.

Reads:

- `GET /activity` — workspace-wide, filterable by action, actor, entity type and date range (`activity:read`).
- `GET /users/:id/activity?scope=all|performed|received` — one person's trail.
- `GET /<module>/:id/activity` — the History panel on a demo, ticket, inquiry, order, article or book.

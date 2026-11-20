# Backend — Email & Inbound Mail

Outgoing transactional email, templates, and turning received email into inquiries
Document version: 12 November 2026

---

## 1. Sending email

Transactional email goes out over SMTP through Nodemailer. `services/email.service.js` is the only place that talks to the mail server.

```js
await emailService.send('<template>', to, data, options);
```

Design rules:

- **`send()` never throws.** A mail server problem must not fail the request that triggered it — an order still saves if its confirmation email cannot be delivered. The function returns `true`/`false` for whether the SMTP server accepted the message, and failures are logged.
- **It is awaited anyway.** On serverless hosts work started after the response is sent can be dropped, so the send completes before the handler returns.
- **An empty recipient is a no-op**, so callers do not have to guard every optional address.
- **In tests nothing leaves the process.** A JSON transport is used and messages are collected in `emailService.outbox`, which the integration tests assert against.
- **Timeouts are explicit** (connection, greeting and socket), so a hanging mail server cannot hang a request.

`options` supports `replyTo`, `cc`, `bcc` and the threading headers `messageId`, `inReplyTo` and `references` — these are what make an emailed inquiry reply land inside the customer's existing mail thread rather than as a new conversation.

---

## 2. Templates

Templates live in `src/emails/`: one shared brand layout (`layout.js`), formatting helpers (`format.js`), hosted HTML pages (`pages.js`, e.g. the unsubscribe confirmation) and one file per message in `templates/`. Each template exports the subject and the body, and receives the data object passed to `send()`.

| Template | Sent when |
|---|---|
| `accountCreated` | a team member's account is created — never contains a password |
| `passwordReset` | an admin resets someone's password |
| `passwordChanged` | a password was changed (security notice to the account owner) |
| `verificationCode` | a 6-digit code is needed: email two-step verification, a sign-in challenge, or a password reset |
| `assignedToYou` | someone else assigns you a demo, ticket, inquiry or order |
| `demoRequestReceived` | a demo is requested from the website |
| `demoScheduled` | a demo is scheduled or rescheduled (sent to every member with an email) |
| `demoCancelled` | a demo is cancelled |
| `ticketReceived` | a website support request arrives, or staff open a ticket with customer notification on |
| `ticketReply` | staff reply to the customer on a ticket |
| `inquiryReceived` | an inquiry arrives from the website contact form or by email |
| `inquiryReply` | staff reply to an inquiry (threaded, with optional cc / bcc) |
| `orderConfirmed` | an order is confirmed, with notification on |
| `orderCancelled` | an order is cancelled, with notification on |
| `orderShipped` | a shipment is created or dispatched with `notifyCustomer` |
| `orderParts` | the line items block shared by the order emails |
| `newsletterWelcome` | someone subscribes on the website, including the one-click unsubscribe link |

### Links and dates inside emails

| Variable | Used for |
|---|---|
| `CRM_URL` | "open in the CRM" links for staff |
| `WEBSITE_URL` | customer-facing links |
| `PUBLIC_API_URL` | image URLs and the hosted unsubscribe page at `/api/v1/public/newsletter/unsubscribe` |
| `EMAIL_TIMEZONE` | the timezone dates and times are printed in (default `Asia/Karachi`) |

Newsletter emails carry an RFC 8058 one-click unsubscribe, backed by the subscriber's `unsubscribe_token`.

---

## 3. Who gets notified

| Event | Recipients |
|---|---|
| Demo scheduled / rescheduled / cancelled | every member of the booking who has an email — the customer, staff members and guests invited by email. Duplicate addresses are collapsed, and `notifyCustomer` (on by default) can suppress it |
| Demo members added | only the people just added receive the invite, not the whole list again |
| Record assigned | the new owner or assignee, unless they assigned it to themselves or already held it |
| Ticket / inquiry reply | the customer; internal notes are never emailed |
| Order confirmed / cancelled / shipped | the customer, when notification is requested on the action |
| Website form submitted | the customer gets the acknowledgement with their reference number |

---

## 4. Inbound email → inquiries

The CRM reads a real mailbox over IMAP (for example a Hostinger account) and turns new messages into inquiries, with no third-party inbound-mail service.

```
IMAP mailbox (IMAP_MAILBOX)
   │  unread messages
   ▼
imapflow  ──  mailparser  ──  normalizeParsedEmail()
   │
   ▼
inquiryService.receiveEmail()
   │
   ├── known Message-ID / existing thread  →  appended to that inquiry as a customer message
   └── new conversation                    →  new inquiry in the configured inbox, auto-assigned
   │
   ▼
message marked as read in the mailbox
```

Behaviour that matters in operation:

- **Idempotent.** Inquiries and messages are matched on the email's `Message-ID`, so re-reading a message never creates a duplicate.
- **Retry-safe.** A message that fails for a temporary reason (database unavailable, for instance) is left unread and picked up on the next check.
- **One check at a time** per server instance, so overlapping schedules cannot double-import.
- **Robots and our own addresses are ignored** — `mailer-daemon`, `postmaster`, `no-reply`, `do-not-reply`, and the service's own SMTP/IMAP addresses never become inquiries.
- **Customers are matched by email** and created as contacts when new, so an emailed inquiry joins the same customer timeline as their demos and orders.
- **Attachments** are stored up to `IMAP_ATTACHMENT_MAX_MB`; larger files are listed on the message with the reason they were skipped. Downloads go through `GET /inquiries/:id/attachments/:attachmentId` and are always served as an attachment, never rendered inline.
- **Replies thread properly.** Outgoing replies set `Reply-To` to the inbound address (so answers come back to the mailbox the CRM reads) and carry `In-Reply-To` / `References` from the last email in the conversation.

### Running the check

| Environment | How |
|---|---|
| Long-running server | set `IMAP_POLL_MINUTES` and the service checks on its own timer |
| Serverless (e.g. Vercel) | set `IMAP_POLL_MINUTES` to `0` and call `GET/POST /api/v1/public/inbound-email/poll` from a scheduler every few minutes, authenticated with the inbound-email token or `Authorization: Bearer <cron secret>` |
| From the CRM | a manager with `inquiries:manage` can run `POST /inquiries/inboxes/check-email` from the inbox settings screen |

Every check returns a summary: `{ checked, created, replies, duplicates, skipped, failed, remaining }`. `remaining` is how much unread mail is still waiting, which makes it obvious when a backlog is being worked through.

`GET /inquiries/inboxes` reports the inbound-email status (configured or not, host, mailbox, poll interval and the poll URL shape) so the setup can be verified from the CRM without server access.

---

## 5. Operating notes

- **Email is optional.** With no SMTP configuration the API runs normally; messages are recorded as not sent. With no IMAP configuration the Email inbox reports itself as unconfigured instead of erroring.
- **Each environment needs its own mailbox and SMTP account.** Pointing staging at the production mailbox would import real customer mail into test data and could email real customers.
- **Deliverability** depends on SPF, DKIM and DMARC being set up for the sending domain — worth verifying whenever `SMTP_FROM` changes.
- **The attachment limit interacts with the host.** On Vercel keep `IMAP_ATTACHMENT_MAX_MB` at 4 or below, since responses are capped near 4.5 MB.
- **Debugging a send:** the logs record the template, recipient and SMTP outcome of every attempt; in tests read `emailService.outbox`.

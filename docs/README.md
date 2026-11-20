# Backend documentation

Reference documentation for the AirGuard CRM REST API. Each file is also published as a Google Doc in
**Google Drive → Airguard Health → Backend**, for sharing with the team and the client.

| # | Document | Covers |
|---|---|---|
| 01 | [Overview & Architecture](01-overview-and-architecture.md) | what the service is, the stack, the `route → validation → controller → service → model` layering, folder map, request lifecycle, the 18 registered modules, cross-cutting behaviour |
| 02 | [Setup & Configuration](02-setup-and-configuration.md) | prerequisites, first run, every environment variable by name and purpose, npm scripts, configuration conventions |
| 03 | [API Reference](03-api-reference.md) | every endpoint with its required permission, grouped by module, including the public website namespace |
| 04 | [Data Model](04-data-model.md) | all 24 tables column by column, the relationship map, the migration list, and how to add a table |
| 05 | [Authentication, Roles & Permissions](05-authentication-roles-and-permissions.md) | sign-in and tokens, two-step verification, password flows, the permission catalogue, built-in roles, account guard rails, transport security, the audit trail |
| 06 | [Email & Inbound Mail](06-email-and-inbound-mail.md) | the send pipeline, all templates and their triggers, who gets notified, and the IMAP inbound-email import |
| 07 | [Testing, Conventions & Deployment](07-testing-conventions-and-deployment.md) | the test suite, module conventions and checklist, local database, deployment and release checklist, known boundaries |
| 08 | [Caching with Redis](08-caching-with-redis.md) | the optional read-through cache: design rules, what is cached and under which tags, invalidation, logging, configuration, `cache:status` |
| 09 | [Media Storage](09-media-storage.md) | images in the Supabase Storage bucket: drivers, upload/serve/delete flow, the `storage_key` migration, moving existing images, configuration |
| 10 | [Work Log — 12 Nov 2026](10-work-log-2026-11-12.md) | everything changed on 12 November 2026 and the deployment steps for it |

## Notes

- **No secrets here.** Environment variables are documented by name and purpose only. Values belong in `.env` (never committed) and in each host's environment settings.
- **The live API reference** is the Swagger UI at `/api/v1/docs`, generated from the same Joi schemas the API enforces. Document 03 is the readable companion to it; an integration test fails the build if a route is added without a documentation entry.
- **Keep these current with the code.** When a module, endpoint, table, permission, email template or environment variable changes, update the matching document in the same change, then re-upload it to the Drive folder.

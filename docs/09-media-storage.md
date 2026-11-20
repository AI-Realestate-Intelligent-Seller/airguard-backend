# Backend — Media Storage (Supabase bucket)

Where uploaded images live, how they are served, and how existing images were moved out of Postgres
Document version: 12 November 2026

---

## 1. What changed

Until 12 November 2026 every uploaded image (avatars, article covers, book covers, inquiry attachments) was stored as bytes in the `media_files.data` column. That made uploads work on Vercel without a disk, but every image request went through the API and the database.

Images now go to a **Supabase Storage bucket**, reached through its S3-compatible API with the AWS SDK (`@aws-sdk/client-s3`). The `media_files` row keeps only the metadata and a pointer to the object (`storage_key`).

Nothing outside the media service and media controller needed to change. Callers still keep a **media id** and use `/api/v1/media/:id`.

---

## 2. Drivers

`STORAGE_DRIVER` picks where new uploads go:

| Driver | New uploads go to | Used by |
|---|---|---|
| `s3` (default) | the Supabase bucket; row has `storage_key`, `data` is null | dev and production |
| `db` | `media_files.data`, as before | the test suite (needs no network) |

**Reading works for both kinds of row whatever the driver is.** If `storage_key` is set the image is in the bucket. If `data` is set it is served from Postgres. Rows written before the switch keep working.

---

## 3. Upload, serve, delete

**Upload** (`media.service.js`)

1. A fresh UUID is generated for the row.
2. The object key is derived from it: `media/<id>.<ext>` (jpg, png, webp, avif or gif from the MIME type). Keys are flat, never collide, and are readable in the Supabase dashboard. Each row maps to exactly one object.
3. The object is uploaded **first**. If the upload fails the request returns `502 Bad Gateway` ("The image could not be stored"), and no row is written that points at a missing object.
4. Then the row is created. If that fails the object is deleted again, so no orphan is left behind.

Objects are uploaded with `Cache-Control: public, max-age=31536000, immutable`, which is safe because ids are random and never reused.

**Serve** (`GET /api/v1/media/:mediaId`, public)

- Bucket-backed row → **302 redirect** to the object's public URL, so the image bytes never pass through the API. A 302 is used rather than 301 because browsers cache a permanent redirect, and it would outlive a bucket move.
- Legacy row → the bytes are sent from Postgres as before.

**Delete**: the row is removed first, then the object. Deleting the object is best effort: a failure is logged as a warning and does not fail the request (the worst case is an orphan object).

---

## 4. Database change

Migration `20261127000001-media-storage-key`:

- adds `media_files.storage_key` (string, nullable)
- makes `media_files.data` nullable

Rolling it back deletes the bucket-backed rows first, because they have no bytes to put back into a NOT NULL column. Move images back into Postgres before a rollback if you need to keep them.

---

## 5. Moving existing images

A one-off script copies images that are still in Postgres into the bucket:

```bash
npm run media:to-bucket -- --dry-run   # report what would move
npm run media:to-bucket                # move them
```

- Requires `STORAGE_DRIVER=s3` and working credentials. Otherwise it stops with an error.
- It is safe to re-run. Rows that already have a `storage_key` are skipped.
- A row's blob is cleared only after its object upload succeeded. Failures are listed and the script exits non-zero.

---

## 6. Configuration

| Variable | Purpose |
|---|---|
| `STORAGE_DRIVER` | `s3` (bucket) or `db` (Postgres column) for new uploads |
| `SUPABASE_STORAGE_BUCKET` | bucket name |
| `SUPABASE_S3_ENDPOINT` | the project's S3 endpoint (`…/storage/v1/s3`) |
| `SUPABASE_S3_REGION` | must equal the Supabase project's own region, or request signing fails with `SignatureDoesNotMatch` |
| `SUPABASE_PROJECT_URL` | used to build the public object URL the API redirects to |
| `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY` | S3 access keys from Supabase → Project Settings → Storage |

Values live only in `.env` and in the host's environment settings, never in documents or commits.

**The bucket must be Public.** The redirect sends the browser straight to the object URL, and a private bucket would answer with 400/403.

---

## 7. Tests

`tests/integration/media.test.js` covers five cases. Object keys and public URLs are built from the media id. The `db` driver keeps bytes in Postgres and serves them from the API. The bucket driver uploads to storage and the API redirects. A failed upload stores nothing. Deleting a bucket-backed image removes its object too. Storage calls are mocked and the test environment sets `STORAGE_DRIVER=db` by default, so the suite never calls Supabase.

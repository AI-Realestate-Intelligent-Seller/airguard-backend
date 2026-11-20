const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const config = require('../config/config');
const logger = require('../config/logger');

/**
 * Supabase Storage, through its S3-compatible API.
 *
 * Objects are addressed by a key we derive from the media id, so a media_files row and
 * its object map 1:1 and can be reconciled by listing the bucket. The bucket must be
 * PUBLIC: `/api/v1/media/:id` redirects the browser straight to the object so image
 * bytes never pass through this server.
 *
 * `SUPABASE_S3_REGION` must match the project's own region (a Supabase project and its
 * storage live in one region), or SigV4 signing fails with SignatureDoesNotMatch.
 */
const EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/gif': 'gif',
};

const isEnabled = () => config.aws.driver === 's3';

let client = null;
/** Built once, lazily: in `db` mode we never need it, and tests have dummy credentials. */
const s3 = () => {
  if (!client) {
    client = new S3Client({
      region: config.aws.region,
      endpoint: config.aws.endpoint,
      forcePathStyle: true, // Supabase serves /<bucket>/<key>, not <bucket>.<host>
      credentials: { accessKeyId: config.aws.accessKeyId, secretAccessKey: config.aws.secretAccessKey },
    });
  }
  return client;
};

/** `media/<id>.<ext>` — flat, collision-free, and readable in the dashboard. */
const objectKey = (id, mimeType) => `media/${id}.${EXTENSIONS[mimeType] || 'bin'}`;

/** Where a browser can fetch the object (bucket must be public). */
const publicUrl = (key) =>
  `${config.aws.projectUrl.replace(/\/$/, '')}/storage/v1/object/public/${config.aws.storageBucketName}/${key}`;

const putObject = async (key, body, mimeType) => {
  await s3().send(
    new PutObjectCommand({
      Bucket: config.aws.storageBucketName,
      Key: key,
      Body: body,
      ContentType: mimeType,
      // ids are random and never reused, so an object is safe to cache forever
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );
  return key;
};

/** Best-effort: a failed delete leaves an orphan object, which must not fail the request. */
const deleteObject = async (key) => {
  if (!key) return;
  try {
    await s3().send(new DeleteObjectCommand({ Bucket: config.aws.storageBucketName, Key: key }));
  } catch (err) {
    logger.warn(`Could not delete storage object ${key}: ${err.message}`);
  }
};

module.exports = { isEnabled, objectKey, publicUrl, putObject, deleteObject, EXTENSIONS };

/**
 * One-off: move images that still live in `media_files.data` into the Supabase Storage
 * bucket. Safe to re-run — rows that already have a `storage_key` are skipped, and the
 * blob is only cleared once the object is confirmed uploaded.
 *
 *   node src/scripts/media-to-bucket.js            # move them
 *   node src/scripts/media-to-bucket.js --dry-run  # just report what would move
 *
 * Needs STORAGE_DRIVER=s3 and working S3 credentials.
 */
const { MediaFile, sequelize } = require('../models');
const storageService = require('../services/storage.service');
const logger = require('../config/logger');

const run = async () => {
  const dryRun = process.argv.includes('--dry-run');
  if (!storageService.isEnabled()) {
    logger.error('STORAGE_DRIVER is not "s3" — nothing to do. Set it and re-run.');
    process.exitCode = 1;
    return;
  }

  const pending = await MediaFile.unscoped().findAll({
    where: { storageKey: null },
    attributes: ['id', 'filename', 'mimeType', 'size', 'data'],
    order: [['createdAt', 'ASC']],
  });
  if (!pending.length) {
    logger.info('No images left in Postgres — nothing to move.');
    return;
  }
  logger.info(`${pending.length} image(s) to move${dryRun ? ' (dry run)' : ''}`);

  let moved = 0;
  let failed = 0;
  for (const media of pending) {
    const key = storageService.objectKey(media.id, media.mimeType);
    if (dryRun) {
      logger.info(`would move ${media.filename} (${media.size} bytes) → ${key}`);
      moved += 1;
      continue; // eslint-disable-line no-continue
    }
    try {
      // eslint-disable-next-line no-await-in-loop
      await storageService.putObject(key, media.data, media.mimeType);
      // eslint-disable-next-line no-await-in-loop
      await MediaFile.update({ storageKey: key, data: null }, { where: { id: media.id } });
      logger.info(`moved ${media.filename} → ${key}`);
      moved += 1;
    } catch (err) {
      logger.error(`FAILED ${media.filename} (${media.id}): ${err.message}`);
      failed += 1;
    }
  }

  logger.info(`Done: ${moved} moved, ${failed} failed.`);
  if (failed) process.exitCode = 1;
};

run()
  .catch((err) => {
    logger.error(err.stack || err.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());

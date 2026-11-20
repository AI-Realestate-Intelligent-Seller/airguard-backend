const crypto = require('crypto');
const { status: httpStatus } = require('http-status');
const { MediaFile } = require('../models');
const ApiError = require('../utils/ApiError');
const storageService = require('./storage.service');

/**
 * Uploaded images.
 *
 * With STORAGE_DRIVER=s3 the bytes go to the Supabase Storage bucket and the row keeps
 * only metadata plus `storageKey`. With STORAGE_DRIVER=db they go into `media_files.data`
 * instead — how this used to work, and what the test suite uses so it needs no network.
 *
 * Either way callers keep a media id and use `/api/v1/media/:id`, so nothing outside
 * this service and the media controller cares which driver is active. Rows written by
 * the old driver keep working: whichever of `storageKey` / `data` is set is used.
 */
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'];
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // keep under Vercel's 4.5 MB request limit

/** Check the file's magic bytes too — the browser-sent mimetype can't be trusted. */
const sniffImage = (buf) => {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.slice(0, 6).toString('ascii').startsWith('GIF8')) return 'image/gif';
  if (buf.slice(4, 12).toString('ascii').startsWith('ftypavi')) return 'image/avif';
  return null;
};

const uploadImage = async (file, ctx = {}) => {
  if (!file) throw new ApiError(httpStatus.BAD_REQUEST, 'Choose an image to upload');
  if (file.size > MAX_IMAGE_BYTES) throw new ApiError(httpStatus.BAD_REQUEST, 'Image must be 4 MB or smaller');
  const mimeType = sniffImage(file.buffer);
  if (!mimeType || !IMAGE_TYPES.includes(mimeType)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Upload a JPG, PNG, WebP, AVIF or GIF image');
  }

  const id = crypto.randomUUID();
  const row = {
    id,
    filename: (file.originalname || 'image').slice(0, 255),
    mimeType,
    size: file.size,
    uploadedById: ctx.actor?.id ?? null,
  };

  if (!storageService.isEnabled()) return MediaFile.create({ ...row, data: file.buffer });

  // upload first: a failed upload must not leave a row pointing at a missing object
  const storageKey = storageService.objectKey(id, mimeType);
  try {
    await storageService.putObject(storageKey, file.buffer, mimeType);
  } catch (err) {
    throw new ApiError(httpStatus.BAD_GATEWAY, `The image could not be stored: ${err.message}`);
  }
  try {
    return await MediaFile.create({ ...row, storageKey, data: null });
  } catch (err) {
    await storageService.deleteObject(storageKey); // don't leak an orphan object
    throw err;
  }
};

/** Metadata plus whatever the row carries: `storageKey` (redirect) or `data` (serve bytes). */
const getFile = async (id) => {
  const media = await MediaFile.unscoped().findByPk(id);
  if (!media) throw new ApiError(httpStatus.NOT_FOUND, 'File not found');
  return media;
};

const deleteMedia = async (id, transaction) => {
  if (!id) return;
  const media = await MediaFile.findByPk(id, { attributes: ['id', 'storageKey'], transaction });
  await MediaFile.destroy({ where: { id }, transaction });
  if (media?.storageKey) await storageService.deleteObject(media.storageKey);
};

module.exports = { uploadImage, getFile, deleteMedia, IMAGE_TYPES, MAX_IMAGE_BYTES, sniffImage };

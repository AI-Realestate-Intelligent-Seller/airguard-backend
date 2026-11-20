const { status: httpStatus } = require('http-status');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { mediaService, storageService } = require('../services');

const uploadImage = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await mediaService.uploadImage(req.file, requestContext(req)));
});

/**
 * Public: media ids are random UUIDs and never reused, so responses are cached forever.
 * A bucket-backed image redirects to the object so its bytes never pass through this
 * server; rows that still carry their bytes are served from here as before.
 */
const getFile = catchAsync(async (req, res) => {
  const media = await mediaService.getFile(req.params.mediaId);
  if (media.storageKey) {
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    // 302, not 301: a permanent redirect sticks in browser caches and would outlive a bucket move
    return res.redirect(httpStatus.FOUND, storageService.publicUrl(media.storageKey));
  }
  res.set({
    'Content-Type': media.mimeType,
    'Content-Length': media.size,
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Cross-Origin-Resource-Policy': 'cross-origin', // the marketing site embeds these
    'X-Content-Type-Options': 'nosniff',
  });
  return res.send(media.data);
});

module.exports = { uploadImage, getFile };

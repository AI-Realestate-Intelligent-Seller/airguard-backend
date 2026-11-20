const multer = require('multer');
const { status: httpStatus } = require('http-status');
const ApiError = require('../utils/ApiError');
const { MAX_IMAGE_BYTES } = require('../services/media.service');

const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } });

/** Accept one image in the multipart field "file" (kept in memory, validated by media.service). */
const singleImage = (req, res, next) =>
  imageUpload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return next(new ApiError(httpStatus.BAD_REQUEST, 'Image must be 4 MB or smaller'));
    return next(new ApiError(httpStatus.BAD_REQUEST, err.message || 'Upload failed'));
  });

/** Proposal attachments: PDF, Office documents, images, text / CSV. */
const DOCUMENT_TYPES = {
  'application/pdf': 'PDF',
  'application/msword': 'Word',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
  'application/vnd.ms-excel': 'Excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel',
  'application/vnd.ms-powerpoint': 'PowerPoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'PowerPoint',
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'text/plain': 'text',
  'text/csv': 'CSV',
};
const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024; // Vercel's request limit is ~4.5 MB

const documentUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 } });

/** One document in the multipart field "file" (kept in memory). */
const singleDocument = (req, res, next) =>
  documentUpload.single('file')(req, res, (err) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return next(new ApiError(httpStatus.BAD_REQUEST, 'Files must be 4 MB or smaller'));
    if (err) return next(new ApiError(httpStatus.BAD_REQUEST, err.message || 'Upload failed'));
    if (!req.file) return next(new ApiError(httpStatus.BAD_REQUEST, 'Choose a file to attach'));
    if (!DOCUMENT_TYPES[req.file.mimetype])
      return next(new ApiError(httpStatus.BAD_REQUEST, 'Attach a PDF, Word, Excel, PowerPoint, image, text or CSV file'));
    return next();
  });

module.exports = { singleImage, singleDocument, DOCUMENT_TYPES, MAX_DOCUMENT_BYTES };

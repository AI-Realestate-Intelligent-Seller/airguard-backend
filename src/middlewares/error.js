const { status: httpStatus } = require('http-status');
const { BaseError, ValidationError, UniqueConstraintError, ForeignKeyConstraintError } = require('sequelize');
const config = require('../config/config');
const logger = require('../config/logger');
const ApiError = require('../utils/ApiError');

/** Convert any thrown error into an ApiError with a sensible status code. */
const errorConverter = (err, req, res, next) => {
  let error = err;
  if (!(error instanceof ApiError)) {
    let statusCode = error.statusCode || error.status || httpStatus.INTERNAL_SERVER_ERROR;
    let { message } = error;
    let isOperational = false;

    if (error instanceof UniqueConstraintError) {
      statusCode = httpStatus.CONFLICT;
      message = error.errors?.map((e) => `${e.path} already exists`).join(', ') || 'Duplicate value';
      isOperational = true;
    } else if (error instanceof ValidationError || error instanceof ForeignKeyConstraintError) {
      statusCode = httpStatus.BAD_REQUEST;
      message = error.errors?.map((e) => e.message).join(', ') || error.message;
      isOperational = true;
    } else if (error instanceof BaseError) {
      statusCode = httpStatus.INTERNAL_SERVER_ERROR;
    } else if (error.type === 'entity.parse.failed') {
      statusCode = httpStatus.BAD_REQUEST;
      message = 'Malformed JSON body';
      isOperational = true;
    }

    error = new ApiError(statusCode, message || httpStatus[statusCode], isOperational, err.stack);
  }
  next(error);
};

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  let { statusCode, message } = err;

  if (config.isProduction && !err.isOperational) {
    statusCode = httpStatus.INTERNAL_SERVER_ERROR;
    message = httpStatus[httpStatus.INTERNAL_SERVER_ERROR];
  }

  res.locals.errorMessage = err.message;

  if (!err.isOperational || statusCode >= 500) {
    logger.error(err);
  }

  res.status(statusCode).send({
    code: statusCode,
    message,
    ...(config.env === 'development' && { stack: err.stack }),
  });
};

module.exports = { errorConverter, errorHandler };

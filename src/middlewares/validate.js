const Joi = require('joi');
const { status: httpStatus } = require('http-status');
const pick = require('../utils/pick');
const ApiError = require('../utils/ApiError');

/**
 * Validate req.params / req.query / req.body against a Joi schema object.
 * Validated (and coerced) values are exposed on req.validated so controllers
 * never read unvalidated input. (In Express 5 req.query is a read-only getter.)
 */
const validate = (schema) => (req, res, next) => {
  const validSchema = pick(schema, ['params', 'query', 'body']);
  // read directly: in Express 5 req.query is a prototype getter, so pick() (hasOwnProperty) would skip it
  const object = Object.fromEntries(Object.keys(validSchema).map((key) => [key, req[key] ?? {}]));
  const { value, error } = Joi.compile(validSchema)
    .prefs({ errors: { label: 'key' }, abortEarly: false, stripUnknown: true })
    .validate(object);

  if (error) {
    const errorMessage = error.details.map((details) => details.message).join(', ');
    return next(new ApiError(httpStatus.BAD_REQUEST, errorMessage));
  }
  req.validated = { params: {}, query: {}, body: {}, ...value };
  if (value.body) req.body = value.body;
  return next();
};

module.exports = validate;

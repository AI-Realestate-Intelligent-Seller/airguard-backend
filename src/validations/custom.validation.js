const Joi = require('joi');

const password = (value, helpers) => {
  if (value.length < 8) {
    return helpers.message('password must be at least 8 characters');
  }
  if (!value.match(/\d/) || !value.match(/[a-zA-Z]/)) {
    return helpers.message('password must contain at least 1 letter and 1 number');
  }
  return value;
};

const uuid = () => Joi.string().guid({ version: ['uuidv4', 'uuidv7'] });

const email = () =>
  Joi.string()
    .trim()
    .lowercase()
    .email({ tlds: { allow: false } })
    .max(255);

/** Optional free text. '' is accepted and stored as null (services normalise it). */
const optionalText = (max) => Joi.string().trim().max(max).allow('', null);

module.exports = { password, uuid, email, optionalText };

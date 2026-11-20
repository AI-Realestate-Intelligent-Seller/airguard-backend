const Joi = require('joi');
const { uuid, optionalText } = require('./custom.validation');
const { values, bookStatuses, currencies } = require('../config/enums');

const bookIdParams = Joi.object().keys({ bookId: uuid().required() });

const fields = {
  title: Joi.string().trim().min(1).max(200),
  shortTitle: optionalText(80),
  subtitle: optionalText(255),
  author: Joi.string().trim().min(1).max(150),
  description: optionalText(20000),
  language: optionalText(40),
  isbn: Joi.string()
    .trim()
    .pattern(/^[0-9Xx-]{10,17}$/)
    .allow('', null)
    .messages({ 'string.pattern.base': 'ISBN must be 10 or 13 digits' }),
  pages: Joi.number().integer().min(1).max(10000).allow(null),
  price: Joi.number().precision(2).min(0).max(100000).allow(null),
  currency: Joi.string().valid(...currencies),
  buyUrl: Joi.string()
    .trim()
    .uri({ scheme: ['http', 'https'] })
    .max(500)
    .allow('', null),
  coverId: uuid().allow(null),
  spineColor: Joi.string()
    .trim()
    .pattern(/^#[0-9a-fA-F]{6}$/)
    .allow('', null)
    .messages({ 'string.pattern.base': 'Spine color must be a hex color like #2d4a63' }),
  featured: Joi.boolean(),
  slug: Joi.string()
    .trim()
    .max(150)
    .pattern(/^[a-z0-9-]*$/)
    .allow('')
    .messages({ 'string.pattern.base': 'Web address may only use lowercase letters, numbers and dashes' }),
};

const getBooks = {
  query: Joi.object().keys({
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid(...values(bookStatuses)),
    sortBy: Joi.string(),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

const createBook = {
  body: Joi.object().keys({ ...fields, title: fields.title.required(), author: fields.author.required() }),
};
const updateBook = { params: bookIdParams, body: Joi.object().keys(fields).min(1) };
const setStatus = {
  params: bookIdParams,
  body: Joi.object().keys({
    status: Joi.string()
      .valid(...values(bookStatuses))
      .required(),
  }),
};
const reorderBooks = { body: Joi.object().keys({ ids: Joi.array().items(uuid()).min(1).max(500).unique().required() }) };
const getBook = { params: bookIdParams };
const getPublicBook = { params: Joi.object().keys({ slug: Joi.string().trim().max(160).required() }) };

module.exports = {
  getBooks,
  createBook,
  updateBook,
  setStatus,
  reorderBooks,
  getBook,
  deleteBook: getBook,
  getBookActivity: getBook,
  getPublicBook,
};

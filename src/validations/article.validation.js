const Joi = require('joi');
const { uuid, optionalText } = require('./custom.validation');
const { values, articleStatuses, articleCategories } = require('../config/enums');

const articleIdParams = Joi.object().keys({ articleId: uuid().required() });
const listStatuses = [...values(articleStatuses), 'scheduled'];

const fields = {
  title: Joi.string().trim().min(1).max(200),
  slug: Joi.string()
    .trim()
    .max(150)
    .pattern(/^[a-z0-9-]*$/)
    .allow('')
    .messages({ 'string.pattern.base': 'Web address may only use lowercase letters, numbers and dashes' }),
  excerpt: optionalText(500),
  content: optionalText(200000),
  coverId: uuid().allow(null),
  coverAlt: optionalText(200),
  category: Joi.string().valid(...values(articleCategories)),
  tags: Joi.array().items(Joi.string().trim().max(40)).max(10),
  seoTitle: optionalText(70),
  seoDescription: optionalText(160),
};

const getArticles = {
  query: Joi.object().keys({
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid(...listStatuses),
    category: Joi.string().valid(...values(articleCategories)),
    tag: Joi.string().trim().max(40),
    sortBy: Joi.string(),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

const createArticle = { body: Joi.object().keys({ ...fields, title: fields.title.required() }) };
const updateArticle = { params: articleIdParams, body: Joi.object().keys(fields).min(1) };
const setStatus = {
  params: articleIdParams,
  body: Joi.object().keys({
    status: Joi.string()
      .valid(...values(articleStatuses))
      .required(),
    // only with status=published: a future date schedules the article
    publishedAt: Joi.date().iso().when('status', { is: 'published', then: Joi.optional(), otherwise: Joi.forbidden() }),
  }),
};
const getArticle = { params: articleIdParams };

const getPublicArticles = {
  query: Joi.object().keys({
    search: Joi.string().trim().max(100).allow(''),
    category: Joi.string().valid(...values(articleCategories)),
    tag: Joi.string().trim().max(40),
    limit: Joi.number().integer().min(1).max(50),
    page: Joi.number().integer().min(1),
  }),
};
const getPublicArticle = { params: Joi.object().keys({ slug: Joi.string().trim().max(160).required() }) };

module.exports = {
  getArticles,
  createArticle,
  updateArticle,
  setStatus,
  getArticle,
  deleteArticle: getArticle,
  getArticleActivity: getArticle,
  getPublicArticles,
  getPublicArticle,
};

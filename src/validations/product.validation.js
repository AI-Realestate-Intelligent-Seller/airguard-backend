const Joi = require('joi');
const { uuid, optionalText } = require('./custom.validation');
const { values, brands, productStatuses, productTypes, currencies } = require('../config/enums');

const productIdParams = Joi.object().keys({ productId: uuid().required() });
const brandIdParams = Joi.object().keys({ brandId: uuid().required() });
const url = () =>
  Joi.string()
    .trim()
    .uri({ scheme: ['http', 'https'] })
    .max(500)
    .allow('', null);

const fields = {
  brandId: uuid(),
  sku: Joi.string()
    .trim()
    .min(1)
    .max(40)
    .pattern(/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/)
    .messages({ 'string.pattern.base': 'SKU may use letters, numbers, spaces, dots, dashes and slashes' }),
  name: Joi.string().trim().min(1).max(200),
  productType: Joi.string().valid(...values(productTypes)),
  role: optionalText(120),
  summary: optionalText(2000),
  positioning: optionalText(2000),
  description: optionalText(20000),
  bestFor: optionalText(1000),
  features: Joi.array()
    .items(Joi.object().keys({ label: Joi.string().trim().min(1).max(300).required() }))
    .max(50),
  specs: Joi.array()
    .items(
      Joi.object().keys({
        label: Joi.string().trim().min(1).max(80).required(),
        value: Joi.string().trim().min(1).max(1000).required(),
      })
    )
    .max(60),
  price: Joi.number().precision(2).min(0).max(1000000).allow(null),
  currency: Joi.string().valid(...currencies),
  sourceUrl: url(),
  notes: optionalText(5000),
  featured: Joi.boolean(),
  slug: Joi.string()
    .trim()
    .max(150)
    .pattern(/^[a-z0-9-]*$/)
    .allow('')
    .messages({ 'string.pattern.base': 'Web address may only use lowercase letters, numbers and dashes' }),
  // the whole gallery in display order; the first image is the main one
  images: Joi.array()
    .items(Joi.object().keys({ mediaId: uuid().required(), altText: optionalText(255) }))
    .max(20),
};

const getProducts = {
  query: Joi.object().keys({
    search: Joi.string().trim().allow(''),
    brand: Joi.string().valid(...values(brands)),
    status: Joi.string().valid(...values(productStatuses)),
    productType: Joi.string().valid(...values(productTypes)),
    sortBy: Joi.string(),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

const createProduct = {
  body: Joi.object().keys({
    ...fields,
    brandId: fields.brandId.required(),
    sku: fields.sku.required(),
    name: fields.name.required(),
    productType: fields.productType.required(),
  }),
};
const updateProduct = { params: productIdParams, body: Joi.object().keys(fields).min(1) };
const setStatus = {
  params: productIdParams,
  body: Joi.object().keys({
    status: Joi.string()
      .valid(...values(productStatuses))
      .required(),
  }),
};
const reorderProducts = {
  body: Joi.object().keys({
    brandId: uuid().required(),
    ids: Joi.array().items(uuid()).min(1).max(500).unique().required(),
  }),
};
const getProduct = { params: productIdParams };

const updateBrand = {
  params: brandIdParams,
  body: Joi.object()
    .keys({
      name: Joi.string().trim().min(1).max(80),
      description: optionalText(2000),
      websiteUrl: url(),
      accentColor: Joi.string()
        .trim()
        .pattern(/^#[0-9a-fA-F]{6}$/)
        .allow('', null)
        .messages({ 'string.pattern.base': 'Accent color must be a hex color like #4067b1' }),
      logoId: uuid().allow(null),
    })
    .min(1),
};

const getPublicProducts = { query: Joi.object().keys({ brand: Joi.string().valid(...values(brands)) }) };
const getPublicProduct = { params: Joi.object().keys({ slug: Joi.string().trim().max(160).required() }) };

module.exports = {
  getProducts,
  createProduct,
  updateProduct,
  setStatus,
  reorderProducts,
  getProduct,
  deleteProduct: getProduct,
  getProductActivity: getProduct,
  updateBrand,
  getPublicProducts,
  getPublicProduct,
};

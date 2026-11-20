const { status: httpStatus } = require('http-status');
const pick = require('../utils/pick');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { productService, activityService } = require('../services');
const { entityTypes } = require('../config/activity');

const getProducts = catchAsync(async (req, res) => {
  const { query } = req.validated;
  const [page, stats] = await Promise.all([
    productService.queryProducts(pick(query, ['search', 'brand', 'status', 'productType']), pick(query, ['sortBy', 'limit', 'page'])),
    productService.getProductStats(),
  ]);
  res.send({ ...page, stats });
});

const getProduct = catchAsync(async (req, res) => {
  res.send(await productService.getProductById(req.params.productId));
});

const createProduct = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await productService.createProduct(req.body, requestContext(req)));
});

const updateProduct = catchAsync(async (req, res) => {
  res.send(await productService.updateProduct(req.params.productId, req.body, requestContext(req)));
});

const setStatus = catchAsync(async (req, res) => {
  res.send(await productService.setProductStatus(req.params.productId, req.body.status, requestContext(req)));
});

const reorderProducts = catchAsync(async (req, res) => {
  res.send(await productService.reorderProducts(req.body.brandId, req.body.ids, requestContext(req)));
});

const deleteProduct = catchAsync(async (req, res) => {
  await productService.deleteProduct(req.params.productId, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

const getProductActivity = catchAsync(async (req, res) => {
  res.send(await activityService.queryEntityActivity(entityTypes.PRODUCT, req.params.productId, { limit: 50 }));
});

const getBrands = catchAsync(async (req, res) => {
  res.send(await productService.listBrands());
});

const updateBrand = catchAsync(async (req, res) => {
  res.send(await productService.updateBrand(req.params.brandId, req.body, requestContext(req)));
});

module.exports = {
  getProducts,
  getProduct,
  createProduct,
  updateProduct,
  setStatus,
  reorderProducts,
  deleteProduct,
  getProductActivity,
  getBrands,
  updateBrand,
};

const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { productValidation: v } = require('../../validations');
const { productController: c } = require('../../controllers');

const router = express.Router();

router
  .route('/')
  .get(auth('products:read'), validate(v.getProducts), c.getProducts)
  .post(auth('products:create'), validate(v.createProduct), c.createProduct);

router.put('/order', auth('products:update'), validate(v.reorderProducts), c.reorderProducts);

// brands live under /products: the same permission module covers them
router.get('/brands', auth('products:read'), c.getBrands);
router.patch('/brands/:brandId', auth('products:update'), validate(v.updateBrand), c.updateBrand);

router
  .route('/:productId')
  .get(auth('products:read'), validate(v.getProduct), c.getProduct)
  .patch(auth('products:update'), validate(v.updateProduct), c.updateProduct)
  .delete(auth('products:delete'), validate(v.deleteProduct), c.deleteProduct);

router.patch('/:productId/status', auth('products:publish'), validate(v.setStatus), c.setStatus);
router.get('/:productId/activity', auth('products:read'), validate(v.getProductActivity), c.getProductActivity);

module.exports = router;

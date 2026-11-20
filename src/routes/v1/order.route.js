const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { orderValidation: v } = require('../../validations');
const { orderController: c } = require('../../controllers');

const router = express.Router();

router
  .route('/')
  .get(auth('orders:read'), validate(v.getOrders), c.getOrders)
  .post(auth('orders:create'), validate(v.createOrder), c.createOrder);
router.get('/stats', auth('orders:read'), c.getStats);

router
  .route('/:orderId')
  .get(auth('orders:read'), validate(v.getOrder), c.getOrder)
  .patch(auth('orders:update'), validate(v.updateOrder), c.updateOrder)
  .delete(auth('orders:delete'), validate(v.deleteOrder), c.deleteOrder);

router.post('/:orderId/status', auth('orders:update'), validate(v.setStatus), c.setStatus);
router.patch('/:orderId/payment', auth('orders:update'), validate(v.updatePayment), c.updatePayment);
router.get('/:orderId/activity', auth('orders:read'), validate(v.getOrderActivity), c.getOrderActivity);

// shipments & tracking
router.post('/:orderId/shipments', auth('orders:update'), validate(v.addShipment), c.addShipment);
router
  .route('/:orderId/shipments/:shipmentId')
  .patch(auth('orders:update'), validate(v.updateShipment), c.updateShipment)
  .delete(auth('orders:update'), validate(v.deleteShipment), c.deleteShipment);

module.exports = router;

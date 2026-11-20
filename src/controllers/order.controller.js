const { status: httpStatus } = require('http-status');
const pick = require('../utils/pick');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { orderService, activityService } = require('../services');
const { entityTypes } = require('../config/activity');

const getOrders = catchAsync(async (req, res) => {
  const { query } = req.validated;
  const filter = pick(query, [
    'search',
    'status',
    'paymentStatus',
    'brand',
    'source',
    'ownerId',
    'contactId',
    'inquiryId',
    'bookingId',
    'from',
    'to',
  ]);
  if (filter.ownerId === 'me') filter.ownerId = req.user.id;
  res.send(await orderService.queryOrders(filter, pick(query, ['sortBy', 'limit', 'page'])));
});

const getStats = catchAsync(async (req, res) => {
  res.send(await orderService.getOrderStats(req.user));
});

const getOrder = catchAsync(async (req, res) => {
  res.send(await orderService.getOrderById(req.params.orderId));
});

const createOrder = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await orderService.createOrder(req.body, requestContext(req)));
});

const updateOrder = catchAsync(async (req, res) => {
  res.send(await orderService.updateOrder(req.params.orderId, req.body, requestContext(req)));
});

const setStatus = catchAsync(async (req, res) => {
  res.send(await orderService.setOrderStatus(req.params.orderId, req.body, requestContext(req)));
});

const updatePayment = catchAsync(async (req, res) => {
  res.send(await orderService.updatePayment(req.params.orderId, req.body, requestContext(req)));
});

const deleteOrder = catchAsync(async (req, res) => {
  await orderService.deleteOrder(req.params.orderId, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

const addShipment = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await orderService.addShipment(req.params.orderId, req.body, requestContext(req)));
});

const updateShipment = catchAsync(async (req, res) => {
  res.send(await orderService.updateShipment(req.params.orderId, req.params.shipmentId, req.body, requestContext(req)));
});

const deleteShipment = catchAsync(async (req, res) => {
  res.send(await orderService.deleteShipment(req.params.orderId, req.params.shipmentId, requestContext(req)));
});

const getOrderActivity = catchAsync(async (req, res) => {
  await orderService.getOrderById(req.params.orderId);
  res.send(await activityService.queryEntityActivity(entityTypes.ORDER, req.params.orderId, { limit: 50 }));
});

module.exports = {
  getOrders,
  getStats,
  getOrder,
  createOrder,
  updateOrder,
  setStatus,
  updatePayment,
  deleteOrder,
  addShipment,
  updateShipment,
  deleteShipment,
  getOrderActivity,
};

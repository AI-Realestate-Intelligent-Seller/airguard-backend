const { status: httpStatus } = require('http-status');
const pick = require('../utils/pick');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { bookingService, activityService } = require('../services');
const { entityTypes } = require('../config/activity');

/** ownerId=me → the signed-in user */
const resolveMe = (value, req) => (value === 'me' ? req.user.id : value);

const getBookings = catchAsync(async (req, res) => {
  const { query } = req.validated;
  const filter = pick(query, ['search', 'status', 'ownerId', 'brand', 'type', 'contactId', 'from', 'to']);
  filter.ownerId = resolveMe(filter.ownerId, req);
  res.send(await bookingService.queryBookings(filter, pick(query, ['sortBy', 'limit', 'page'])));
});

const getAgenda = catchAsync(async (req, res) => {
  const { from, to, ownerId } = req.validated.query;
  res.send(await bookingService.listAgenda({ from, to, ownerId: resolveMe(ownerId, req) }));
});

const getStats = catchAsync(async (req, res) => {
  res.send(await bookingService.getBookingStats(req.user));
});

const getBooking = catchAsync(async (req, res) => {
  res.send(await bookingService.getBookingById(req.params.bookingId));
});

const createBooking = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await bookingService.createBooking(req.body, requestContext(req)));
});

const updateBooking = catchAsync(async (req, res) => {
  res.send(await bookingService.updateBooking(req.params.bookingId, req.body, requestContext(req)));
});

const scheduleBooking = catchAsync(async (req, res) => {
  res.send(await bookingService.scheduleBooking(req.params.bookingId, req.body, requestContext(req)));
});

const assignBooking = catchAsync(async (req, res) => {
  res.send(await bookingService.assignBooking(req.params.bookingId, req.body.ownerId, requestContext(req)));
});

const transitionBooking = catchAsync(async (req, res) => {
  const { action, ...body } = req.body;
  res.send(await bookingService.transitionBooking(req.params.bookingId, action, body, requestContext(req)));
});

const deleteBooking = catchAsync(async (req, res) => {
  await bookingService.deleteBooking(req.params.bookingId, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

const getBookingActivity = catchAsync(async (req, res) => {
  await bookingService.getBookingById(req.params.bookingId);
  res.send(await activityService.queryEntityActivity(entityTypes.BOOKING, req.params.bookingId, { limit: 50 }));
});

/** Replace the meeting's members (customers + staff). */
const updateMembers = catchAsync(async (req, res) => {
  const { booking, emailed } = await bookingService.updateMembers(req.params.bookingId, req.body, requestContext(req));
  res.send({ ...booking.toJSON(), emailed });
});

module.exports = {
  resolveMe,
  getBookings,
  getAgenda,
  getStats,
  getBooking,
  createBooking,
  updateBooking,
  scheduleBooking,
  assignBooking,
  transitionBooking,
  deleteBooking,
  getBookingActivity,
  updateMembers,
};

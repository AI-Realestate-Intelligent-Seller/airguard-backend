const { status: httpStatus } = require('http-status');
const pick = require('../utils/pick');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { supportService, activityService } = require('../services');
const { entityTypes } = require('../config/activity');

const getTickets = catchAsync(async (req, res) => {
  const { query } = req.validated;
  const filter = pick(query, ['search', 'status', 'priority', 'category', 'brand', 'assigneeId', 'contactId']);
  if (filter.assigneeId === 'me') filter.assigneeId = req.user.id;
  res.send(await supportService.queryTickets(filter, pick(query, ['sortBy', 'limit', 'page'])));
});

const getStats = catchAsync(async (req, res) => {
  res.send(await supportService.getTicketStats(req.user));
});

const getTicket = catchAsync(async (req, res) => {
  res.send(await supportService.getTicketDetails(req.params.ticketId));
});

const createTicket = catchAsync(async (req, res) => {
  const ticket = await supportService.createTicket(req.body, requestContext(req));
  res.status(httpStatus.CREATED).send(await supportService.getTicketDetails(ticket.id));
});

const updateTicket = catchAsync(async (req, res) => {
  res.send(await supportService.updateTicket(req.params.ticketId, req.body, requestContext(req)));
});

const setStatus = catchAsync(async (req, res) => {
  res.send(await supportService.setTicketStatus(req.params.ticketId, req.body.status, requestContext(req)));
});

const assignTicket = catchAsync(async (req, res) => {
  res.send(await supportService.assignTicket(req.params.ticketId, req.body.assigneeId, requestContext(req)));
});

const addMessage = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await supportService.addMessage(req.params.ticketId, req.body, requestContext(req)));
});

const deleteTicket = catchAsync(async (req, res) => {
  await supportService.deleteTicket(req.params.ticketId, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

const getTicketActivity = catchAsync(async (req, res) => {
  res.send(await activityService.queryEntityActivity(entityTypes.TICKET, req.params.ticketId, { limit: 50 }));
});

module.exports = {
  getTickets,
  getStats,
  getTicket,
  createTicket,
  updateTicket,
  setStatus,
  assignTicket,
  addMessage,
  deleteTicket,
  getTicketActivity,
};

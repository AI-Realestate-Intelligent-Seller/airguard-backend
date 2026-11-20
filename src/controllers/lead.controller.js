const { status: httpStatus } = require('http-status');
const pick = require('../utils/pick');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { leadService, activityService } = require('../services');
const { entityTypes } = require('../config/activity');

const getLeads = catchAsync(async (req, res) => {
  const { query } = req.validated;
  const filter = pick(query, ['search', 'status', 'brand', 'source', 'ownerId']);
  if (filter.ownerId === 'me') filter.ownerId = req.user.id;
  res.send(await leadService.queryLeads(filter, pick(query, ['sortBy', 'limit', 'page'])));
});

const getStats = catchAsync(async (req, res) => {
  res.send(await leadService.getLeadStats());
});

const getLead = catchAsync(async (req, res) => {
  res.send(await leadService.getLeadById(req.params.leadId));
});

const createLead = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await leadService.createLead(req.body, requestContext(req)));
});

const updateLead = catchAsync(async (req, res) => {
  res.send(await leadService.updateLead(req.params.leadId, req.body, requestContext(req)));
});

const convertLead = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await leadService.convertLead(req.params.leadId, req.body, requestContext(req)));
});

const deleteLead = catchAsync(async (req, res) => {
  await leadService.deleteLead(req.params.leadId, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

const deleteLeads = catchAsync(async (req, res) => {
  res.send(await leadService.deleteLeads(req.body.ids, requestContext(req)));
});

const importLeads = catchAsync(async (req, res) => {
  res.send(await leadService.importLeads(req.body, requestContext(req)));
});

const getLeadActivity = catchAsync(async (req, res) => {
  await leadService.getLeadById(req.params.leadId);
  res.send(await activityService.queryEntityActivity(entityTypes.LEAD, req.params.leadId, { limit: 50 }));
});

module.exports = { deleteLeads, importLeads, getLeads, getStats, getLead, createLead, updateLead, convertLead, deleteLead, getLeadActivity };

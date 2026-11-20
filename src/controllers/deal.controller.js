const { status: httpStatus } = require('http-status');
const pick = require('../utils/pick');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { dealService, proposalService, activityService } = require('../services');
const { entityTypes } = require('../config/activity');

const getDeals = catchAsync(async (req, res) => {
  const { query } = req.validated;
  const filter = pick(query, [
    'search',
    'status',
    'stage',
    'brand',
    'source',
    'ownerId',
    'contactId',
    'inquiryId',
    'bookingId',
    'orderId',
    'leadId',
    'overdue',
  ]);
  if (filter.ownerId === 'me') filter.ownerId = req.user.id;
  res.send(await dealService.queryDeals(filter, pick(query, ['sortBy', 'limit', 'page']), req.user));
});

const getStats = catchAsync(async (req, res) => {
  res.send(await dealService.getDealStats(req.user));
});

const getDeal = catchAsync(async (req, res) => {
  res.send(await dealService.getDealById(req.params.dealId, req.user));
});

const createDeal = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await dealService.createDeal(req.body, requestContext(req)));
});

const updateDeal = catchAsync(async (req, res) => {
  res.send(await dealService.updateDeal(req.params.dealId, req.body, requestContext(req)));
});

const setStage = catchAsync(async (req, res) => {
  res.send(await dealService.setDealStage(req.params.dealId, req.body, requestContext(req)));
});

const deleteDeal = catchAsync(async (req, res) => {
  await dealService.deleteDeal(req.params.dealId, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

const getDealActivity = catchAsync(async (req, res) => {
  await dealService.getDealById(req.params.dealId, req.user);
  res.send(await activityService.queryEntityActivity(entityTypes.DEAL, req.params.dealId, { limit: 50 }));
});

/* ---- proposals ---- */
const listProposals = catchAsync(async (req, res) => {
  res.send(await proposalService.listProposals(req.params.dealId, req.user));
});

const uploadProposalFile = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await proposalService.uploadFile(req.params.dealId, req.file, requestContext(req)));
});

/** Attachments are private (prices, terms): served only to people who can see the deal. */
const getProposalFile = catchAsync(async (req, res) => {
  const file = await proposalService.getFile(req.params.dealId, req.params.fileId, req.user);
  res.set({
    'Content-Type': file.mimeType,
    'Content-Length': file.size,
    'Content-Disposition': `attachment; filename="${encodeURIComponent(file.filename)}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.send(file.data);
});

const createProposal = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await proposalService.createProposal(req.params.dealId, req.body, requestContext(req)));
});

const updateProposal = catchAsync(async (req, res) => {
  res.send(await proposalService.updateProposal(req.params.dealId, req.params.proposalId, req.body, requestContext(req)));
});

const sendProposal = catchAsync(async (req, res) => {
  res.send(await proposalService.sendNow(req.params.dealId, req.params.proposalId, requestContext(req)));
});

const cancelProposal = catchAsync(async (req, res) => {
  res.send(await proposalService.cancelSchedule(req.params.dealId, req.params.proposalId, requestContext(req)));
});

const deleteProposal = catchAsync(async (req, res) => {
  await proposalService.deleteProposal(req.params.dealId, req.params.proposalId, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

module.exports = {
  getDeals,
  getStats,
  getDeal,
  createDeal,
  updateDeal,
  setStage,
  deleteDeal,
  getDealActivity,
  listProposals,
  uploadProposalFile,
  getProposalFile,
  createProposal,
  updateProposal,
  sendProposal,
  cancelProposal,
  deleteProposal,
};

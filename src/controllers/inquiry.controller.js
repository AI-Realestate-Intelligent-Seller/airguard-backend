const { status: httpStatus } = require('http-status');
const pick = require('../utils/pick');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { inquiryService, inquiryInboxService, activityService, imapInboxService } = require('../services');
const { entityTypes } = require('../config/activity');

const inboxIdFor = async (key) => (key ? (await inquiryInboxService.getInboxOrFail(key)).id : undefined);

const getInquiries = catchAsync(async (req, res) => {
  const { query } = req.validated;
  const filter = pick(query, ['search', 'status', 'priority', 'channel', 'brand', 'assigneeId', 'contactId', 'followUp']);
  if (filter.assigneeId === 'me') filter.assigneeId = req.user.id;
  filter.inboxId = await inboxIdFor(query.inbox);
  res.send(await inquiryService.queryInquiries(filter, pick(query, ['sortBy', 'limit', 'page'])));
});

const getStats = catchAsync(async (req, res) => {
  res.send(await inquiryService.getInquiryStats(await inboxIdFor(req.validated.query.inbox), req.user));
});

const getInquiry = catchAsync(async (req, res) => {
  res.send(await inquiryService.getInquiryDetails(req.params.inquiryId));
});

const createInquiry = catchAsync(async (req, res) => {
  const inquiry = await inquiryService.createInquiry(req.body, requestContext(req));
  res.status(httpStatus.CREATED).send(await inquiryService.getInquiryDetails(inquiry.id));
});

const updateInquiry = catchAsync(async (req, res) => {
  res.send(await inquiryService.updateInquiry(req.params.inquiryId, req.body, requestContext(req)));
});

const setStatus = catchAsync(async (req, res) => {
  res.send(await inquiryService.setInquiryStatus(req.params.inquiryId, req.body.status, requestContext(req)));
});

const assignInquiry = catchAsync(async (req, res) => {
  res.send(await inquiryService.assignInquiry(req.params.inquiryId, req.body.assigneeId, requestContext(req)));
});

const addMessage = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await inquiryService.addMessage(req.params.inquiryId, req.body, requestContext(req)));
});

const deleteInquiry = catchAsync(async (req, res) => {
  await inquiryService.deleteInquiry(req.params.inquiryId, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

/** Types a browser could run as a page: always served as plain downloads. */
const ACTIVE_TYPES =
  /^(text\/html|application\/xhtml|image\/svg|text\/xml|application\/xml|application\/javascript|text\/javascript)/i;

/** Download a received email's attachment (staff only; never rendered inline). */
const getAttachment = catchAsync(async (req, res) => {
  const file = await inquiryService.getAttachment(req.params.inquiryId, req.params.attachmentId);
  const ascii = file.filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  res.set({
    'Content-Type': ACTIVE_TYPES.test(file.mimeType) ? 'application/octet-stream' : file.mimeType,
    'Content-Length': file.data.length,
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
  });
  res.send(file.data);
});

const getInquiryActivity = catchAsync(async (req, res) => {
  res.send(await activityService.queryEntityActivity(entityTypes.INQUIRY, req.params.inquiryId, { limit: 50 }));
});

/* ---- inboxes ---- */
const getInboxes = catchAsync(async (req, res) => {
  const inboxes = await inquiryInboxService.listInboxes(req.user, {
    includeInactive: !!req.validated.query.includeInactive,
  });
  res.send({ inboxes, inboundEmail: { ...inquiryInboxService.inboundEmailStatus(), imap: imapInboxService.status() } });
});

/** Check the IMAP mailbox now (managers; the same import a cron runs). */
const checkEmail = catchAsync(async (req, res) => {
  res.send(await imapInboxService.checkMailbox());
});

const createInbox = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await inquiryInboxService.createInbox(req.body, requestContext(req)));
});

const updateInbox = catchAsync(async (req, res) => {
  res.send(await inquiryInboxService.updateInbox(req.params.inboxId, req.body, requestContext(req)));
});

module.exports = {
  getInquiries,
  getStats,
  getInquiry,
  createInquiry,
  updateInquiry,
  setStatus,
  assignInquiry,
  addMessage,
  deleteInquiry,
  getInquiryActivity,
  getAttachment,
  getInboxes,
  createInbox,
  updateInbox,
  checkEmail,
};

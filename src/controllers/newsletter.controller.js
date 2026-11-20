const { status: httpStatus } = require('http-status');
const pick = require('../utils/pick');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { newsletterService } = require('../services');

const getSubscribers = catchAsync(async (req, res) => {
  const { query } = req.validated;
  res.send(
    await newsletterService.querySubscribers(
      pick(query, ['search', 'status', 'source']),
      pick(query, ['sortBy', 'limit', 'page'])
    )
  );
});

const getStats = catchAsync(async (req, res) => {
  res.send(await newsletterService.getStats(req.validated.query.days));
});

/** CSV: quote every field, neutralise spreadsheet formulas (=, +, -, @). */
const csvCell = (value) => {
  let s = value === null || value === undefined ? '' : value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

const exportSubscribers = catchAsync(async (req, res) => {
  const { ids } = req.validated.query;
  const rows = await newsletterService.listForExport({
    ...pick(req.validated.query, ['search', 'status', 'source']),
    ...(ids && { ids: ids.split(',') }),
  });
  const header = ['email', 'first_name', 'status', 'source', 'subscribed_at', 'unsubscribed_at', 'unsubscribe_reason'];
  const lines = rows.map((r) =>
    [r.email, r.firstName, r.status, r.source, r.subscribedAt, r.unsubscribedAt, r.unsubscribeReason].map(csvCell).join(',')
  );
  const stamp = new Date().toISOString().slice(0, 10);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="newsletter-subscribers-${stamp}.csv"`);
  res.send(`﻿${[header.join(','), ...lines].join('\r\n')}\r\n`);
});

const addSubscriber = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await newsletterService.addSubscriber(req.body, requestContext(req)));
});

const updateSubscriber = catchAsync(async (req, res) => {
  res.send(await newsletterService.updateSubscriber(req.params.subscriberId, req.body));
});

const setStatus = catchAsync(async (req, res) => {
  res.send(await newsletterService.setSubscriberStatus(req.params.subscriberId, req.body, requestContext(req)));
});

const deleteSubscribers = catchAsync(async (req, res) => {
  res.send(await newsletterService.deleteSubscribers(req.body.ids, requestContext(req)));
});

const deleteSubscriber = catchAsync(async (req, res) => {
  await newsletterService.deleteSubscriber(req.params.subscriberId, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

module.exports = {
  getSubscribers,
  getStats,
  exportSubscribers,
  addSubscriber,
  updateSubscriber,
  setStatus,
  deleteSubscriber,
  deleteSubscribers,
  csvCell,
};

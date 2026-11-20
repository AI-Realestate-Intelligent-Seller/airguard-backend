const { status: httpStatus } = require('http-status');
const pick = require('../utils/pick');
const catchAsync = require('../utils/catchAsync');
const config = require('../config/config');
const { notificationService } = require('../services');
const realtime = require('../services/realtime.service');

// everything here is the signed-in person's own notifications
const getNotifications = catchAsync(async (req, res) => {
  const { query } = req.validated;
  res.send(await notificationService.listNotifications(req.user.id, pick(query, ['status', 'category', 'since']), pick(query, ['limit', 'page'])));
});

const getUnreadCount = catchAsync(async (req, res) => {
  res.send({ unreadCount: await notificationService.unreadCount(req.user.id) });
});

const markRead = catchAsync(async (req, res) => {
  res.send(await notificationService.markRead(req.user.id, req.body));
});

const deleteNotifications = catchAsync(async (req, res) => {
  res.send(await notificationService.deleteNotifications(req.user.id, req.body));
});

const getPreferences = catchAsync(async (req, res) => {
  res.send(await notificationService.getPreferences(req.user.id));
});

const updatePreferences = catchAsync(async (req, res) => {
  res.send(await notificationService.updatePreferences(req.user.id, req.body));
});

/**
 * Live stream (server-sent events). Events: `hello` { unreadCount } on connect, `notification`
 * (a new one), `count` { unreadCount } (read elsewhere), `reconnect` before the server closes it.
 * It closes itself after NOTIFICATION_STREAM_SECONDS (serverless hosts cap how long a request may
 * run); the CRM reconnects and fetches anything newer than the last one it saw.
 */
const stream = catchAsync(async (req, res) => {
  if (!config.notifications.stream) return res.status(httpStatus.NO_CONTENT).send();
  const userId = req.user.id;
  res.status(httpStatus.OK).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // nginx / proxies: don't buffer
  });
  res.flushHeaders?.();
  const write = (chunk) => {
    if (!res.writableEnded) res.write(chunk);
  };
  const send = (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  write('retry: 3000\n\n');
  send('hello', { unreadCount: await notificationService.unreadCount(userId), reconnectIn: config.notifications.streamSeconds });
  const off = realtime.subscribe(userId, (e) => send(e.type, e.data));
  const beat = setInterval(() => write(': ping\n\n'), 20000); // keeps proxies from closing an idle connection
  const limit = setTimeout(() => {
    send('reconnect', {});
    res.end();
  }, config.notifications.streamSeconds * 1000);
  const done = () => {
    clearInterval(beat);
    clearTimeout(limit);
    off();
  };
  req.on('close', done);
  res.on('finish', done);
  return undefined;
});

module.exports = { getNotifications, getUnreadCount, markRead, deleteNotifications, getPreferences, updatePreferences, stream };

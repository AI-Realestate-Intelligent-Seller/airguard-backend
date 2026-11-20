/**
 * Read a mailbox over IMAP (e.g. Hostinger) and turn new emails into inquiries — the same
 * handling as the inbound-email webhook, without a third-party service.
 *
 * Each check: unread messages in IMAP_MAILBOX → inquiryService.receiveEmail → mark as read.
 * Re-reading a message never duplicates it (receiveEmail matches the Message-ID).
 * A message that fails for a temporary reason (database down…) stays unread and is retried
 * on the next check.
 */
const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const { status: httpStatus } = require('http-status');
const config = require('../config/config');
const logger = require('../config/logger');
const ApiError = require('../utils/ApiError');
const { normalizeParsedEmail } = require('../utils/inboundEmail');
const inquiryService = require('./inquiry.service');

const isConfigured = () => !!(config.imap.user && config.imap.password);

/** Our own addresses and mail robots: never turned into inquiries. */
const ROBOT = /^(mailer-daemon|postmaster|no-?reply|do-?not-?reply)@/i;
const ownAddresses = () =>
  new Set(
    [
      config.imap.user,
      config.inboundEmail.address,
      config.smtp.from?.match(/<([^>]+)>/)?.[1] || config.smtp.from,
      config.smtp.user,
    ]
      .filter(Boolean)
      .map((a) => String(a).trim().toLowerCase())
  );

const status = () => ({
  configured: isConfigured(),
  host: config.imap.host,
  user: config.imap.user || null,
  mailbox: config.imap.mailbox,
  pollMinutes: config.imap.pollMinutes,
  pollUrl: `${config.urls.api}/api/v1/public/inbound-email/poll?token=…`,
});

let running = null; // one check at a time per server

/**
 * Import unread emails. Returns { checked, created, replies, duplicates, skipped, failed, remaining }.
 * @param {{ limit?: number }} [options]
 */
const checkMailbox = async ({ limit = config.imap.batch } = {}) => {
  if (!isConfigured()) throw new ApiError(httpStatus.NOT_FOUND, 'IMAP is not configured (set IMAP_USER and IMAP_PASSWORD)');
  if (running) return running; // a check is already in progress: share its result

  running = (async () => {
    const summary = { checked: 0, created: 0, replies: 0, duplicates: 0, skipped: 0, failed: 0, remaining: 0 };
    const client = new ImapFlow({
      host: config.imap.host,
      port: config.imap.port,
      secure: config.imap.secure,
      auth: { user: config.imap.user, pass: config.imap.password },
      logger: false,
      socketTimeout: 30000,
    });
    try {
      await client.connect();
    } catch (err) {
      throw new ApiError(
        httpStatus.BAD_GATEWAY,
        `Could not sign in to ${config.imap.host}: ${err.responseText || err.message}`
      );
    }
    const lock = await client.getMailboxLock(config.imap.mailbox);
    try {
      const uids = (await client.search({ seen: false }, { uid: true })) || [];
      const own = ownAddresses();
      summary.remaining = Math.max(0, uids.length - limit);
      for (const uid of uids.slice(0, limit)) {
        summary.checked += 1;
        const ref = String(uid);
        try {
          const message = await client.fetchOne(ref, { source: true }, { uid: true });
          const email = normalizeParsedEmail(await simpleParser(message.source));
          if (!email.fromEmail || own.has(email.fromEmail) || ROBOT.test(email.fromEmail)) {
            summary.skipped += 1;
          } else {
            const result = await inquiryService.receiveEmail(email, { actor: null });
            if (result.duplicate) summary.duplicates += 1;
            else if (result.created) summary.created += 1;
            else summary.replies += 1;
          }
          await client.messageFlagsAdd(ref, ['\\Seen'], { uid: true });
        } catch (err) {
          if (err instanceof ApiError && err.statusCode < 500) {
            // nothing we can do with it (no sender…): don't retry forever
            summary.skipped += 1;
            await client.messageFlagsAdd(ref, ['\\Seen'], { uid: true }).catch(() => {});
          } else {
            summary.failed += 1;
            logger.warn(`IMAP: message ${uid} not imported, will retry: ${err.message}`);
            await client.messageFlagsRemove(ref, ['\\Seen'], { uid: true }).catch(() => {});
          }
        }
      }
    } finally {
      lock.release();
      await client.logout().catch(() => {});
    }
    if (summary.checked)
      logger.info(
        `IMAP: checked ${summary.checked}, ${summary.created} new, ${summary.replies} replies, ${summary.skipped} skipped, ${summary.failed} failed`
      );
    return summary;
  })();

  try {
    return await running;
  } finally {
    running = null;
  }
};

/** Long-running servers (not Vercel): check every IMAP_POLL_MINUTES. Returns a stop function. */
const startPolling = () => {
  if (!isConfigured() || !config.imap.pollMinutes) return () => {};
  const run = () => checkMailbox().catch((err) => logger.warn(`IMAP check failed: ${err.message}`));
  logger.info(`IMAP: checking ${config.imap.user} every ${config.imap.pollMinutes} min`);
  run();
  const timer = setInterval(run, config.imap.pollMinutes * 60000);
  return () => clearInterval(timer);
};

module.exports = { isConfigured, status, checkMailbox, startPolling };

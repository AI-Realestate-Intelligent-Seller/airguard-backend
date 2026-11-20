const nodemailer = require('nodemailer');
const config = require('../config/config');
const logger = require('../config/logger');
const templates = require('../emails');

/**
 * Transactional email via SMTP (nodemailer).
 * - send() never throws: a mail failure must not fail the request that triggered it.
 * - It is awaited by callers, because on serverless hosts work after the response may be dropped.
 * - In tests nothing leaves the process; messages are collected in `outbox`.
 */
const outbox = [];
let transporter;

const getTransporter = () => {
  if (transporter) return transporter;
  transporter =
    config.env === 'test'
      ? nodemailer.createTransport({ jsonTransport: true })
      : nodemailer.createTransport({
          host: config.smtp.host,
          port: config.smtp.port,
          secure: config.smtp.ssl, // true for 465, false for 587 (STARTTLS)
          auth: { user: config.smtp.user, pass: config.smtp.pass },
          connectionTimeout: 10000,
          greetingTimeout: 10000,
          socketTimeout: 15000,
        });
  return transporter;
};

/**
 * @param {keyof templates} template - file name in src/emails/templates
 * @param {string} to - recipient address (skipped when empty)
 * @param {Object} data - passed to the template
 * @param {Object} [options] - { replyTo, messageId, inReplyTo, references } (threading headers for inquiry emails), { cc, bcc } (address lists),
 *   attachments: [{ filename, content (Buffer), contentType }]
 * @returns {Promise<boolean>} whether the message was accepted by the SMTP server
 */
const send = async (template, to, data, { replyTo, messageId, inReplyTo, references, cc, bcc, attachments } = {}) => {
  if (!to) return false;
  try {
    const { subject, html, text, oneClickUrl } = templates[template](data);
    const message = {
      from: config.smtp.from,
      to,
      subject,
      html,
      text,
      ...(cc?.length && { cc }),
      ...(bcc?.length && { bcc }),
      ...(attachments?.length && { attachments }),
      ...(replyTo && { replyTo }),
      ...(messageId && { messageId }),
      ...(inReplyTo && { inReplyTo }),
      ...(references && { references }),
      // one-click unsubscribe button in Gmail / Apple Mail (RFC 8058)
      ...(oneClickUrl && {
        list: { unsubscribe: { url: oneClickUrl, comment: 'Unsubscribe' } },
        headers: { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      }),
    };
    // summary taken before sending: the transport may rewrite attachment content (e.g. to base64)
    const attached = attachments?.map((a) => ({ filename: a.filename, contentType: a.contentType, size: a.content?.length }));
    await getTransporter().sendMail(message);
    if (config.env === 'test')
      outbox.push({
        template,
        to,
        cc,
        bcc,
        subject,
        html,
        text,
        headers: message.headers,
        list: message.list,
        replyTo,
        attachments: attached,
        messageId,
        inReplyTo,
        references,
      });
    logger.info(
      `email "${template}" sent to ${to}${cc?.length ? ` (cc ${cc.length})` : ''}${bcc?.length ? ` (bcc ${bcc.length})` : ''}`
    );
    return true;
  } catch (err) {
    logger.warn(`email "${template}" to ${to} failed: ${err.message}`);
    return false;
  }
};

/** Check SMTP credentials (used by GET /health?smtp=1 style checks or a script). */
const verify = () => getTransporter().verify();

module.exports = { send, verify, outbox };

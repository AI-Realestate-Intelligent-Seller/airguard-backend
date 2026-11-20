/**
 * Shared email shell — "Clean Air" brand: brand-blue header (as on airguardhealth.com),
 * aqua accent stripe, mist canvas and brand-blue call-to-action, matching the CRM. Table-based with inline styles so it renders in Gmail/Outlook/Apple Mail.
 */
const config = require('../config/config');

const C = {
  brand: '#4067b1', // site accent blue: header, buttons, links
  brandLight: '#c2cee6',
  aqua: '#1ba6b5', // highlight stripe
  navy: '#172236',
  navySoft: '#55678a',
  canvas: '#f4f7fb',
  soft: '#f4f7fb', // cards, code box
  line: '#e1e6ef',
  ink: '#172236',
  white: '#ffffff',
};
const FONT = "'Inter', 'Segoe UI', Helvetica, Arial, sans-serif";

/** Escape user-provided text before putting it in HTML. */
const esc = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Multi-line user text → escaped HTML with line breaks. */
const multiline = (v) => esc(v).replace(/\r?\n/g, '<br>');

const paragraph = (html) => `<p style="margin:0 0 16px;font:400 15px/1.65 ${FONT};color:${C.ink};">${html}</p>`;

const heading = (text) =>
  `<h1 style="margin:0 0 12px;font:600 22px/1.3 ${FONT};color:${C.navy};letter-spacing:-0.01em;">${esc(text)}</h1>`;

const button = (label, href) => `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;">
    <tr><td style="border-radius:10px;background:${C.brand};">
      <a href="${esc(href)}" target="_blank" style="display:inline-block;padding:12px 22px;font:600 14px/1 ${FONT};color:${C.white};text-decoration:none;border-radius:10px;">${esc(label)}</a>
    </td></tr>
  </table>`;

/** Label / value rows in a soft card, e.g. demo details. rows: [[label, value], …] (values are escaped). */
const detailsCard = (rows) => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 24px;background:${C.soft};border:1px solid ${C.line};border-radius:12px;">
    ${rows
      .filter(([, v]) => v !== null && v !== undefined && v !== '')
      .map(
        ([label, value], i) => `
      <tr>
        <td style="padding:12px 18px;${i ? `border-top:1px solid ${C.line};` : ''}font:500 12px/1.4 ${FONT};color:${C.navySoft};text-transform:uppercase;letter-spacing:0.06em;width:38%;vertical-align:top;">${esc(label)}</td>
        <td style="padding:12px 18px;${i ? `border-top:1px solid ${C.line};` : ''}font:600 14px/1.5 ${FONT};color:${C.ink};vertical-align:top;">${multiline(value)}</td>
      </tr>`
      )
      .join('')}
  </table>`;

/** Quoted block for a message (ticket reply, customer's own words). */
const quote = (text) => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 24px;">
    <tr><td style="padding:16px 18px;background:${C.soft};border-left:3px solid ${C.brand};border-radius:0 10px 10px 0;font:400 15px/1.65 ${FONT};color:${C.ink};">${multiline(text)}</td></tr>
  </table>`;

const muted = (html) => `<p style="margin:0 0 12px;font:400 13px/1.6 ${FONT};color:${C.navySoft};">${html}</p>`;

/**
 * @param {Object} o
 * @param {string} o.preheader - inbox preview text
 * @param {string} o.body - inner HTML (use the helpers above)
 * @param {'customer'|'staff'} [o.audience] - footer wording
 * @param {string} [o.footerNote] - extra footer HTML (e.g. unsubscribe link)
 */
const layout = ({ preheader = '', body, audience = 'customer', footerNote = '' }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>AirGuard Health</title>
</head>
<body style="margin:0;padding:0;background:${C.canvas};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.canvas};">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
      <tr><td style="background:${C.brand};border-radius:16px 16px 0 0;padding:24px 32px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
          <td style="width:32px;height:32px;background:${C.white};border-radius:9px;text-align:center;font:700 16px/32px ${FONT};color:${C.brand};">A</td>
          <td style="padding-left:12px;font:700 16px/1 ${FONT};color:${C.white};letter-spacing:0.08em;">AIRGUARD <span style="color:${C.brandLight};font-weight:600;letter-spacing:0.04em;">HEALTH</span></td>
        </tr></table>
      </td></tr>
      <tr><td style="height:4px;background:${C.aqua};line-height:4px;font-size:0;">&nbsp;</td></tr>
      <tr><td style="background:${C.white};padding:36px 32px 20px;border-radius:0 0 16px 16px;border:1px solid ${C.line};border-top:0;">
        ${body}
      </td></tr>
      <tr><td style="padding:24px 32px 8px;text-align:center;">
        <p style="margin:0 0 6px;font:500 12px/1.6 ${FONT};color:${C.navySoft};">
          ${audience === 'staff' ? 'Sent by AirGuard CRM to members of the AirGuard Health team.' : `AirGuard Health · <a href="${esc(config.urls.website)}" style="color:${C.navySoft};">${esc(config.urls.website.replace(/^https?:\/\//, ''))}</a>`}
        </p>
        ${footerNote ? `<p style="margin:0;font:400 12px/1.6 ${FONT};color:${C.navySoft};">${footerNote}</p>` : ''}
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

module.exports = { layout, heading, paragraph, button, detailsCard, quote, muted, esc, multiline, C, FONT };

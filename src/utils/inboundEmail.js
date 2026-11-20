/**
 * Turn an email read from the IMAP mailbox (parsed by mailparser) into the shape the inquiry
 * service works with:
 *   { fromEmail, fromName, cc[], subject, text, messageId, inReplyTo, references[], autoSubmitted,
 *     attachments: [{ filename, contentType, size, content }] }
 */

/** "Jane Doe <jane@x.com>" → { name: 'Jane Doe', email: 'jane@x.com' } */
const parseAddress = (value = '') => {
  const raw = String(value).trim();
  const m = raw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim() || null, email: m[2].trim().toLowerCase() };
  const email = raw.match(/[^\s<>"]+@[^\s<>"]+/)?.[0];
  return { name: null, email: email ? email.toLowerCase() : null };
};

const htmlToText = (html = '') =>
  String(html)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Drop the quoted thread under a reply ("On … wrote:", "> …", Outlook's "From: … Sent: …"). */
const stripQuotedReply = (text = '') => {
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  const cut = lines.findIndex(
    (l, i) =>
      /^On .{3,200}wrote:\s*$/i.test(l.trim()) ||
      /^-{2,}\s*Original Message\s*-{2,}/i.test(l.trim()) ||
      (/^From:\s/i.test(l.trim()) && /^(Sent|Date):\s/i.test((lines[i + 1] || '').trim()))
  );
  const kept = (cut === -1 ? lines : lines.slice(0, cut)).filter(
    (l, i, arr) => !(l.startsWith('>') && arr.slice(i).every((x) => !x.trim() || x.startsWith('>')))
  );
  const result = kept.join('\n').trim();
  return result || String(text).trim();
};

/** Message-IDs ("<a@b>") out of a header value or a list of them. */
const ids = (value) => (Array.isArray(value) ? value.join(' ') : String(value || '')).match(/<[^>]+>/g) || [];

/**
 * A message parsed by mailparser → the inquiry service's email shape.
 * @param {import('mailparser').ParsedMail} parsed
 */
const normalizeParsedEmail = (parsed) => {
  const from = parsed.from?.value?.[0] || {};
  const fromEmail = parseAddress(from.address || '').email;
  const text = parsed.text || htmlToText(parsed.html || '');
  const header = (name) => {
    const v = parsed.headers?.get?.(name);
    return typeof v === 'string' ? v : v?.value || v?.text || null;
  };
  const auto = header('auto-submitted');
  // Cc can be one address object or a list of them
  const cc = [parsed.cc || []]
    .flat()
    .flatMap((a) => a?.value || [])
    .map((v) => parseAddress(v.address || '').email)
    .filter(Boolean);
  return {
    fromEmail: fromEmail || null,
    fromName: from.name || null,
    cc: [...new Set(cc)],
    subject:
      String(parsed.subject || '')
        .trim()
        .slice(0, 200) || '(no subject)',
    text: stripQuotedReply(text || '').slice(0, 50000),
    messageId: parsed.messageId ? String(parsed.messageId).trim().slice(0, 300) : null,
    inReplyTo: parsed.inReplyTo ? ids(parsed.inReplyTo)[0] || String(parsed.inReplyTo).trim() : null,
    references: ids(parsed.references),
    autoSubmitted: !!auto && String(auto).toLowerCase() !== 'no',
    // real attachments only: images embedded in the HTML body (signature logos…) are "related"
    attachments: (parsed.attachments || [])
      .filter((a) => !a.related && a.content)
      .map((a, i) => ({
        filename: String(a.filename || `attachment-${i + 1}`)
          .replace(/[\\/\r\n]/g, '_')
          .slice(0, 255),
        contentType: String(a.contentType || 'application/octet-stream')
          .toLowerCase()
          .slice(0, 150),
        size: a.size || a.content.length,
        content: a.content,
      })),
  };
};

module.exports = { normalizeParsedEmail, parseAddress, stripQuotedReply, htmlToText };

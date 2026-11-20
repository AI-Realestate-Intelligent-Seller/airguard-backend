const { layout, heading, paragraph, quote, muted, esc } = require('../layout');
const f = require('../format');

/** Customer: a staff reply on their ticket. */
module.exports = ({ ticket, body, author, resolved = false }) => ({
  subject: `Re: [${ticket.reference}] ${ticket.subject}`,
  html: layout({
    preheader: body.slice(0, 120),
    body: [
      heading(resolved ? 'Your request has been resolved' : 'New reply to your request'),
      quote(body),
      paragraph(
        `Best regards,<br><strong>${esc(f.name(author) || 'AirGuard Health Support')}</strong><br><span style="color:#55678a;">AirGuard Health Support</span>`
      ),
      muted(
        resolved
          ? `We've marked <strong>${ticket.reference}</strong> as resolved. If anything still isn't right, reply to this email and we'll reopen it.`
          : `Reply to this email to continue the conversation. Reference: <strong>${ticket.reference}</strong>`
      ),
    ].join(''),
  }),
  text: `${body}\n\n— ${f.name(author) || 'AirGuard Health Support'}\nReference: ${ticket.reference}`,
});

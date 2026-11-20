const { layout, heading, paragraph, quote, muted, esc } = require('../layout');
const f = require('../format');

/** Customer: a staff reply on their inquiry. Replying to this email threads back into the inquiry. */
module.exports = ({ inquiry, body, author, canReply }) => ({
  subject: `Re: [${inquiry.reference}] ${inquiry.subject}`,
  html: layout({
    preheader: body.slice(0, 120),
    body: [
      heading(`Re: ${inquiry.subject}`),
      paragraph(`Hi ${esc(f.firstName(inquiry.contact))},`),
      quote(body),
      paragraph(
        `Best regards,<br><strong>${esc(f.name(author) || 'AirGuard Health')}</strong>${author?.jobTitle ? `<br><span style="color:#55678a;">${esc(author.jobTitle)}</span>` : ''}<br><span style="color:#55678a;">AirGuard Health</span>`
      ),
      muted(
        canReply
          ? `Just reply to this email to continue the conversation. Reference: <strong>${inquiry.reference}</strong>`
          : `Reference: <strong>${inquiry.reference}</strong>`
      ),
    ].join(''),
  }),
  text: `Hi ${f.firstName(inquiry.contact)},\n\n${body}\n\n— ${f.name(author) || 'AirGuard Health'}\nReference: ${inquiry.reference}`,
});

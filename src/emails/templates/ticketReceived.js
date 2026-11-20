const { layout, heading, paragraph, detailsCard, quote, muted, esc } = require('../layout');
const f = require('../format');

/** Customer: support request received. */
module.exports = ({ ticket, message }) => ({
  subject: `[${ticket.reference}] We received your request: ${ticket.subject}`,
  html: layout({
    preheader: `Your support request ${ticket.reference} has been received.`,
    body: [
      heading("We've received your request"),
      paragraph(`Hi ${esc(f.firstName(ticket.contact))},`),
      paragraph('Thanks for getting in touch. Our support team will review your request and reply as soon as possible.'),
      detailsCard([
        ['Reference', ticket.reference],
        ['Subject', ticket.subject],
        ['Topic', f.categoryLabel(ticket.category)],
        ['Product', ticket.brand ? f.productLabel(ticket.brand, ticket.productName) : ''],
      ]),
      message ? `${muted('Your message')}${quote(message)}` : '',
      muted(`Keep the reference <strong>${ticket.reference}</strong> in the subject line if you reply.`),
    ].join(''),
  }),
  text: `Hi ${f.firstName(ticket.contact)},\n\nWe've received your request "${ticket.subject}" and will reply soon.\nReference: ${ticket.reference}\n\nAirGuard Health Support`,
});

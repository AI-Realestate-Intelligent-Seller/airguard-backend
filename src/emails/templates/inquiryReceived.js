const { layout, heading, paragraph, detailsCard, quote, muted, esc } = require('../layout');
const f = require('../format');

/** Customer: their website inquiry was received. */
module.exports = ({ inquiry, message }) => ({
  subject: `[${inquiry.reference}] We received your message: ${inquiry.subject}`,
  html: layout({
    preheader: `Thanks for contacting AirGuard Health. Your reference is ${inquiry.reference}.`,
    body: [
      heading('Thanks, we received your message'),
      paragraph(`Hi ${esc(f.firstName(inquiry.contact))},`),
      paragraph('A member of our team will get back to you shortly, usually within one business day.'),
      detailsCard([
        ['Reference', inquiry.reference],
        ['Subject', inquiry.subject],
        ['Topic', inquiry.inbox?.name],
        ['Product', inquiry.brand ? f.productLabel(inquiry.brand, inquiry.productName) : ''],
        ['Order', inquiry.orderNumber],
      ]),
      message ? `${muted('Your message')}${quote(message)}` : '',
      muted(`If you write to us again about this, keep <strong>${inquiry.reference}</strong> in the subject line.`),
    ].join(''),
  }),
  text: `Hi ${f.firstName(inquiry.contact)},\n\nWe received your message "${inquiry.subject}" and will get back to you shortly.\nReference: ${inquiry.reference}\n\nAirGuard Health`,
});

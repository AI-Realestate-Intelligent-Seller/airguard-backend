const { layout, heading, paragraph, detailsCard, muted, esc } = require('../layout');
const f = require('../format');

/** Customer: order cancelled. */
module.exports = ({ order, reason }) => ({
  subject: `Your order ${order.reference} has been cancelled`,
  html: layout({
    preheader: `Order ${order.reference} has been cancelled.`,
    body: [
      heading('Your order has been cancelled'),
      paragraph(`Hi ${esc(f.firstName(order.contact))},`),
      paragraph(`Order <strong>${esc(order.reference)}</strong> has been cancelled.`),
      detailsCard([
        ['Order', order.reference],
        ['Total', f.money(order.total, order.currency)],
        ['Reason', reason],
        [
          'Paid',
          Number(order.amountPaid) > 0
            ? `${f.money(order.amountPaid, order.currency)}. We'll be in touch about your refund.`
            : '',
        ],
      ]),
      muted("If this wasn't expected, just reply to this email and we'll help."),
    ].join(''),
  }),
  text: `Hi ${f.firstName(order.contact)},\n\nOrder ${order.reference} has been cancelled.${reason ? `\nReason: ${reason}` : ''}\n\nAirGuard Health`,
});

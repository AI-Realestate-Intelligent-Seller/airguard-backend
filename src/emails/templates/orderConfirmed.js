const { layout, heading, paragraph, detailsCard, muted, esc } = require('../layout');
const f = require('../format');
const { itemsTable, itemsText } = require('./orderParts');

/** Customer: order confirmed, with items, totals and where it will be delivered. */
module.exports = ({ order }) => ({
  subject: `Your order ${order.reference} is confirmed`,
  html: layout({
    preheader: `${order.reference} · ${f.money(order.total, order.currency)}`,
    body: [
      heading('Thank you for your order'),
      paragraph(`Hi ${esc(f.firstName(order.contact))},`),
      paragraph(`We've confirmed your order <strong>${esc(order.reference)}</strong>. We'll email you again when it ships.`),
      itemsTable(order),
      detailsCard([
        ['Order', order.reference],
        [
          'Payment',
          [
            f.paymentMethodLabel(order.paymentMethod),
            Number(order.balanceDue) > 0 ? `${f.money(order.balanceDue, order.currency)} due` : 'Paid',
          ]
            .filter(Boolean)
            .join(' · '),
        ],
        ['Deliver to', f.address(order.shippingAddress)],
      ]),
      muted('Questions about your order? Just reply to this email.'),
    ].join(''),
  }),
  text: `Hi ${f.firstName(order.contact)},\n\nYour order ${order.reference} is confirmed.\n\n${itemsText(order)}\n\nTotal: ${f.money(order.total, order.currency)}\n\nWe'll email you again when it ships.\n\nAirGuard Health`,
});

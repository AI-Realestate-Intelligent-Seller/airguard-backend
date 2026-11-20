const { layout, heading, paragraph, detailsCard, button, muted, esc } = require('../layout');
const f = require('../format');
const { itemsTable } = require('./orderParts');

/**
 * Customer: (part of) the order is on its way — or packed with a tracking number and about to
 * leave (preparing) — with the carrier and tracking.
 */
module.exports = ({ order, shipment, partial = false, preparing = false }) => {
  const only = new Map((shipment.items || []).map((i) => [i.orderItemId, i.quantity]));
  return {
    subject: preparing
      ? `${partial ? 'Part of your order' : 'Your order'} ${order.reference} is packed: here's your tracking`
      : `${partial ? 'Part of your order' : 'Your order'} ${order.reference} is on its way`,
    html: layout({
      preheader: `${f.carrierLabel(shipment)}${shipment.trackingNumber ? ` · tracking ${shipment.trackingNumber}` : ''}`,
      body: [
        heading(
          preparing
            ? partial
              ? 'Part of your order is packed'
              : 'Your order is packed'
            : partial
              ? 'Part of your order has shipped'
              : 'Your order has shipped'
        ),
        paragraph(`Hi ${esc(f.firstName(order.contact))},`),
        paragraph(
          preparing
            ? `${partial ? 'Some items from order' : 'Order'} <strong>${esc(order.reference)}</strong> ${partial ? 'are' : 'is'} packed and will be handed to the courier shortly. You can follow it with the tracking details below.`
            : partial
              ? `Some items from order <strong>${esc(order.reference)}</strong> are on their way. We'll let you know when the rest ships.`
              : `Good news: order <strong>${esc(order.reference)}</strong> is on its way.`
        ),
        detailsCard([
          ['Courier', f.carrierLabel(shipment)],
          ['Tracking number', shipment.trackingNumber],
          [
            'Expected',
            shipment.estimatedDelivery
              ? new Date(`${shipment.estimatedDelivery}T12:00:00Z`).toLocaleDateString('en-GB', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })
              : '',
          ],
          ['Deliver to', f.address(order.shippingAddress)],
        ]),
        shipment.trackingUrl ? button('Track your parcel', shipment.trackingUrl) : '',
        itemsTable(order, { only, totals: false }),
        muted('Questions about your delivery? Just reply to this email.'),
      ].join(''),
    }),
    text: `Hi ${f.firstName(order.contact)},\n\nOrder ${order.reference} is on its way with ${f.carrierLabel(shipment)}.${shipment.trackingNumber ? `\nTracking number: ${shipment.trackingNumber}` : ''}${shipment.trackingUrl ? `\nTrack: ${shipment.trackingUrl}` : ''}\n\nAirGuard Health`,
  };
};

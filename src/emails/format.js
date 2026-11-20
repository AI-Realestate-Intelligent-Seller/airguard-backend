const config = require('../config/config');
const { brands, bookingTypes, ticketCategories, shipmentCarriers, paymentMethods } = require('../config/enums');

const label = (list, v) => list.find((o) => o.value === v)?.label || v || '';

/** "Thursday, 12 November 2026 · 3:30 PM PKT" in the configured timezone. */
const formatWhen = (date) => {
  if (!date) return '';
  const d = new Date(date);
  const opts = { timeZone: config.emailTimezone };
  const day = d.toLocaleDateString('en-GB', { ...opts, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { ...opts, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  return `${day} · ${time}`;
};

const name = (p) => (p ? [p.firstName, p.lastName].filter(Boolean).join(' ') || p.email : '');
const firstName = (p) => p?.firstName || 'there';

/** "AirGuard · XP", but just "AirGuard XP" when the product name already includes the brand. */
const productLabel = (brand, productName) => {
  const b = label(brands, brand);
  if (!productName) return b;
  return productName.toLowerCase().startsWith(b.toLowerCase()) ? productName : [b, productName].filter(Boolean).join(' · ');
};

/** "USD 12,500" / "USD 1,299.50" (no decimals when whole). */
const money = (amount, currency = 'USD') => {
  const n = Number(amount || 0);
  return `${currency} ${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
};

/** One line per field of a shipping address. */
const address = (a) =>
  a
    ? [a.name, a.line1, a.line2, [a.city, a.region, a.postalCode].filter(Boolean).join(', '), a.country, a.phone]
        .filter(Boolean)
        .join('\n')
    : '';

const carrierLabel = (shipment) =>
  (shipment.carrier === 'other' && shipment.carrierName) || label(shipmentCarriers, shipment.carrier);

module.exports = {
  money,
  address,
  carrierLabel,
  paymentMethodLabel: (v) => label(paymentMethods, v),
  formatWhen,
  name,
  firstName,
  productLabel,
  brandLabel: (v) => label(brands, v),
  demoTypeLabel: (v) => label(bookingTypes, v),
  categoryLabel: (v) => label(ticketCategories, v),
};

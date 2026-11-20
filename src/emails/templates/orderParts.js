const { C, FONT, esc } = require('../layout');
const f = require('../format');

/** Items table with totals. `only` = Map(orderItemId → quantity) to list just part of the order (a shipment). */
const itemsTable = (order, { only, totals = true } = {}) => {
  const rows = (order.items || [])
    .filter((i) => !only || only.has(i.id))
    .map((i) => {
      const qty = only ? only.get(i.id) : i.quantity;
      return `<tr>
        <td style="padding:10px 0;border-top:1px solid ${C.line};font:500 14px/1.45 ${FONT};color:${C.ink};">${esc(i.name)}${i.sku ? `<br><span style="font:400 12px/1.4 ${FONT};color:${C.navySoft};">${esc(i.sku)}</span>` : ''}</td>
        <td style="padding:10px 0 10px 12px;border-top:1px solid ${C.line};font:400 14px/1.45 ${FONT};color:${C.navySoft};text-align:right;white-space:nowrap;">× ${qty}</td>
        ${totals ? `<td style="padding:10px 0 10px 12px;border-top:1px solid ${C.line};font:600 14px/1.45 ${FONT};color:${C.ink};text-align:right;white-space:nowrap;">${esc(f.money(i.lineTotal, order.currency))}</td>` : ''}
      </tr>`;
    })
    .join('');
  const sum = (label, value, strong = false) =>
    `<tr><td colspan="2" style="padding:${strong ? '10px' : '4px'} 0 4px;${strong ? `border-top:1px solid ${C.line};` : ''}font:${strong ? 600 : 400} 14px/1.4 ${FONT};color:${strong ? C.ink : C.navySoft};text-align:right;">${label}</td>
      <td style="padding:${strong ? '10px' : '4px'} 0 4px 12px;${strong ? `border-top:1px solid ${C.line};` : ''}font:${strong ? 700 : 500} 14px/1.4 ${FONT};color:${C.ink};text-align:right;white-space:nowrap;">${esc(value)}</td></tr>`;
  const money = (v) => f.money(v, order.currency);
  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 24px;">
    ${rows}
    ${
      totals
        ? [
            sum('Subtotal', money(order.subtotal)),
            Number(order.discountTotal) ? sum('Discount', `− ${money(order.discountTotal)}`) : '',
            Number(order.shippingFee) ? sum('Shipping', money(order.shippingFee)) : '',
            Number(order.taxTotal) ? sum('Tax', money(order.taxTotal)) : '',
            sum('Total', money(order.total), true),
          ].join('')
        : ''
    }
  </table>`;
};

const itemsText = (order) => (order.items || []).map((i) => `- ${i.name} × ${i.quantity}`).join('\n');

module.exports = { itemsTable, itemsText };

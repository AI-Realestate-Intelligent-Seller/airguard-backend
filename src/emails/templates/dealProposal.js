const { layout, paragraph, muted, esc, multiline } = require('../layout');
const f = require('../format');
const { itemsTable } = require('./orderParts');

/**
 * Customer: a proposal from the sales team. The message is the salesperson's own text; the
 * deal's products and prices are listed when includeProducts is on; files come as attachments.
 */
module.exports = ({ proposal, deal, sender, files = [] }) => {
  const products = proposal.includeProducts && deal.items?.length;
  const total = f.money(deal.value, deal.currency);
  const signature = sender ? [f.name(sender), sender.jobTitle, 'AirGuard Health'].filter(Boolean).join('\n') : 'AirGuard Health';
  return {
    subject: proposal.subject,
    html: layout({
      preheader: products ? `${proposal.subject} · ${total}` : proposal.subject,
      body: [
        paragraph(multiline(proposal.message)),
        products ? itemsTable({ items: deal.items, currency: deal.currency, subtotal: deal.value, total: deal.value }) : '',
        files.length ? muted(`Attached: ${files.map((x) => esc(x.filename)).join(', ')}`) : '',
        paragraph(multiline(signature)),
        muted('Questions? Just reply to this email.'),
      ].join(''),
    }),
    text: [
      proposal.message,
      products ? `\n${deal.items.map((i) => `- ${i.name} × ${i.quantity}: ${f.money(i.lineTotal, deal.currency)}`).join('\n')}\nTotal: ${total}` : '',
      files.length ? `\nAttached: ${files.map((x) => x.filename).join(', ')}` : '',
      `\n${signature}`,
    ]
      .filter(Boolean)
      .join('\n'),
  };
};

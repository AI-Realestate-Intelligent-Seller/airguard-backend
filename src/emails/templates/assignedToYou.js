const config = require('../../config/config');
const { layout, heading, paragraph, detailsCard, button, esc } = require('../layout');
const f = require('../format');

/**
 * Staff: a demo, ticket or inquiry was assigned to you.
 * kind: 'demo' | 'ticket' | 'inquiry' | 'order' | 'deal'. assignedBy null = automatic (round-robin).
 */
const KINDS = {
  demo: { noun: 'Demo', long: 'demo booking', open: 'Open the demo' },
  ticket: { noun: 'Ticket', long: 'support ticket', open: 'Open the ticket' },
  inquiry: { noun: 'Inquiry', long: 'inquiry', open: 'Open the inquiry' },
  order: { noun: 'Order', long: 'order', open: 'Open the order' },
  deal: { noun: 'Deal', long: 'deal', open: 'Open the deal' },
};

module.exports = ({ kind, record, assignee, assignedBy }) => {
  const isDemo = kind === 'demo';
  const k = KINDS[kind] || KINDS.ticket;
  const isOrder = kind === 'order';
  const isDeal = kind === 'deal';
  const title = isDemo
    ? `${f.brandLabel(record.brand)} demo for ${f.name(record.contact)}`
    : isOrder
      ? `Order for ${f.name(record.contact)}`
      : isDeal
        ? record.title
        : record.subject;
  const link =
    {
      demo: `${config.urls.crm}/demos?booking=${record.id}`,
      ticket: `${config.urls.crm}/support/${record.id}`,
      inquiry: `${config.urls.crm}/inquiries/${record.inbox?.key}/${record.id}`,
      order: `${config.urls.crm}/orders/${record.id}`,
      deal: `${config.urls.crm}/sales/${record.id}`,
    }[kind] || `${config.urls.crm}/support/${record.id}`;
  const by = assignedBy
    ? `${esc(f.name(assignedBy) || 'a teammate')} assigned this ${k.long} to you.`
    : `this new ${k.long} was assigned to you automatically${record.inbox ? ` from the ${esc(record.inbox.name)} inbox` : ''}.`;
  return {
    subject: `${k.noun} ${record.reference} assigned to you`,
    html: layout({
      audience: 'staff',
      preheader: assignedBy
        ? `${f.name(assignedBy)} assigned ${record.reference} to you.`
        : `${record.reference} was assigned to you.`,
      body: [
        heading(`${record.reference} is now yours`),
        paragraph(`Hi ${esc(f.firstName(assignee))}, ${by}`),
        detailsCard(
          isDeal
            ? [
                ['Deal', title],
                ['Customer', [f.name(record.contact), record.contact?.organization?.name].filter(Boolean).join(' · ')],
                ['Brand', record.brand ? f.brandLabel(record.brand) : ''],
                ['Value', record.value ? f.money(record.value, record.currency) : ''],
                ['Next step', [record.nextStep, record.nextStepAt ? f.formatWhen(record.nextStepAt) : ''].filter(Boolean).join(' · ')],
              ]
            : isOrder
            ? [
                ['Customer', [f.name(record.contact), record.contact?.organization?.name].filter(Boolean).join(' · ')],
                ['Items', (record.items || []).map((i) => `${i.name} × ${i.quantity}`).join('\n')],
                ['Total', f.money(record.total, record.currency)],
              ]
            : isDemo
              ? [
                  ['Demo', title],
                  ['Organization', record.contact?.organization?.name],
                  ['When', record.scheduledAt ? f.formatWhen(record.scheduledAt) : 'Not scheduled yet'],
                ]
              : [
                  ['Subject', title],
                  ['Customer', f.name(record.contact)],
                  ['Priority', record.priority],
                  ...(kind === 'inquiry'
                    ? [
                        ['Inbox', record.inbox?.name],
                        ['Follow up by', record.followUpAt ? f.formatWhen(record.followUpAt) : ''],
                      ]
                    : []),
                ]
        ),
        button(k.open, link),
      ].join(''),
    }),
    text: `Hi ${f.firstName(assignee)},\n\n${record.reference} (${title}) was assigned to you.\n${link}`,
  };
};

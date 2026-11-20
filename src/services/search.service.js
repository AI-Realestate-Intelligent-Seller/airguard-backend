const { hasPermission } = require('../config/permissions');
const { brands } = require('../config/enums');
const bookingService = require('./booking.service');
const supportService = require('./support.service');
const bookService = require('./book.service');
const productService = require('./product.service');
const dealService = require('./deal.service');
const leadService = require('./lead.service');
const articleService = require('./article.service');
const inquiryService = require('./inquiry.service');
const orderService = require('./order.service');
const contactService = require('./contact.service');
const newsletterService = require('./newsletter.service');
const userService = require('./user.service');

const name = (p) => (p ? [p.firstName, p.lastName].filter(Boolean).join(' ') || p.email : '');
const brandLabel = (v) => brands.find((b) => b.value === v)?.label || v;

/**
 * Global search (⌘K). Each source runs only if the user may read that module.
 * Every hit: { type, id, title, subtitle, url, status? } — url is a CRM route.
 */
const SOURCES = [
  {
    type: 'demo',
    permission: 'demos:read',
    run: (q, limit) => bookingService.queryBookings({ search: q }, { limit }),
    map: (b) => ({
      title: `${b.reference} · ${name(b.contact)}`,
      subtitle: [brandLabel(b.brand), b.productName, b.contact?.organization?.name].filter(Boolean).join(' · '),
      url: `/demos?booking=${b.id}`,
      status: b.status,
    }),
  },
  {
    type: 'ticket',
    permission: 'support:read',
    run: (q, limit) => supportService.queryTickets({ search: q }, { limit }),
    map: (t) => ({
      title: `${t.reference} · ${t.subject}`,
      subtitle: name(t.contact),
      url: `/support/${t.id}`,
      status: t.status,
    }),
  },
  {
    type: 'deal',
    permission: 'sales:read',
    // only the deals this person can see
    run: (q, limit, actor) => dealService.queryDeals({ search: q }, { limit }, actor),
    map: (d) => ({
      title: `${d.reference} · ${d.title}`,
      subtitle: [name(d.contact), d.contact?.organization?.name, brandLabel(d.brand)].filter(Boolean).join(' · '),
      url: `/sales/${d.id}`,
      status: d.stage,
    }),
  },
  {
    type: 'lead',
    permission: 'leads:read',
    run: (q, limit) => leadService.queryLeads({ search: q }, { limit }),
    map: (l) => ({
      title: `${l.reference} · ${name(l.contact)}`,
      subtitle: [l.contact?.organization?.name, l.interest, brandLabel(l.brand)].filter(Boolean).join(' · '),
      url: `/leads?lead=${l.id}`,
      status: l.status,
    }),
  },
  {
    type: 'product',
    permission: 'products:read',
    run: (q, limit) => productService.queryProducts({ search: q }, { limit }),
    map: (p) => ({
      title: p.name,
      subtitle: [p.sku, p.brand?.name].filter(Boolean).join(' · '),
      url: `/products/${p.id}`,
      status: p.status,
    }),
  },
  {
    type: 'book',
    permission: 'books:read',
    run: (q, limit) => bookService.queryBooks({ search: q }, { limit }),
    map: (b) => ({
      title: b.title,
      subtitle: [b.subtitle, b.author].filter(Boolean).join(' · '),
      url: `/books?book=${b.id}`,
      status: b.status,
    }),
  },
  {
    type: 'inquiry',
    permission: 'inquiries:read',
    run: (q, limit) => inquiryService.queryInquiries({ search: q }, { limit }),
    map: (i) => ({
      title: `${i.reference} · ${i.subject}`,
      subtitle: [name(i.contact), i.inbox?.name].filter(Boolean).join(' · '),
      url: `/inquiries/${i.inbox?.key}/${i.id}`,
      status: i.status,
    }),
  },
  {
    type: 'order',
    permission: 'orders:read',
    run: (q, limit) => orderService.queryOrders({ search: q }, { limit }),
    map: (o) => ({
      title: `${o.reference} · ${name(o.contact)}`,
      subtitle: [
        o.items
          ?.map((i) => i.name)
          .slice(0, 2)
          .join(', '),
        `${o.currency} ${Number(o.total).toLocaleString('en-US')}`,
      ]
        .filter(Boolean)
        .join(' · '),
      url: `/orders/${o.id}`,
      status: o.status,
    }),
  },
  {
    type: 'article',
    permission: 'articles:read',
    run: (q, limit) => articleService.queryArticles({ search: q }, { limit }),
    map: (a) => ({
      title: a.title,
      subtitle: [a.excerpt].filter(Boolean).join(''),
      url: `/articles/${a.id}`,
      status: a.scheduled ? 'scheduled' : a.status,
    }),
  },
  {
    type: 'customer',
    permission: 'customers:read',
    run: (q, limit) => contactService.queryContacts({ search: q }, { limit }),
    // no Customers page until Phase 4 — open their demos/tickets via search instead
    map: (c) => ({
      title: name(c),
      subtitle: [c.email || c.phone, c.organization?.name].filter(Boolean).join(' · '),
      url: null,
    }),
  },
  {
    type: 'subscriber',
    permission: 'newsletter:read',
    run: (q, limit) => newsletterService.querySubscribers({ search: q }, { limit }),
    map: (s) => ({
      title: s.email,
      subtitle: s.firstName || '',
      url: `/newsletter?q=${encodeURIComponent(s.email)}`,
      status: s.status,
    }),
  },
  {
    type: 'user',
    permission: 'users:read',
    run: (q, limit) => userService.queryUsers({ search: q }, { limit }),
    map: (u) => ({
      title: u.fullName,
      subtitle: [u.email, u.role?.name].filter(Boolean).join(' · '),
      url: `/users/${u.id}`,
      status: u.isActive ? 'active' : 'inactive',
      avatarUrl: u.avatarUrl,
    }),
  },
];

const search = async (q, actor, limit = 5) => {
  const sources = SOURCES.filter((s) => hasPermission(actor.permissions, s.permission));
  const pages = await Promise.all(sources.map((s) => s.run(q, limit, actor)));
  return sources.flatMap((s, i) => pages[i].results.map((r) => ({ type: s.type, id: r.id, ...s.map(r) })));
};

module.exports = { search };

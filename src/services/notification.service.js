const { Op } = require('sequelize');
const { status: httpStatus } = require('http-status');
const { Notification, User, Role } = require('../models');
const ApiError = require('../utils/ApiError');
const logger = require('../config/logger');
const { hasPermission } = require('../config/permissions');
const { brands } = require('../config/enums');
const emailService = require('./email.service');
const realtime = require('./realtime.service');

/**
 * In-app notifications. Who gets one follows roles:
 *   - the person it concerns (assigned to you, your proposal went out, your role changed), or
 *   - everyone whose role holds the permission for that work (a new website demo request goes
 *     to people with demos:assign; a website order to people with orders:update…).
 * The person who did something is never notified about their own action. People can mute
 * whole categories. Each new notification is pushed to the person's open CRM tabs at once.
 */

const CATEGORIES = [
  { value: 'inquiries', label: 'Inquiries' },
  { value: 'sales', label: 'Sales pipeline' },
  { value: 'leads', label: 'Leads' },
  { value: 'demos', label: 'Demo bookings' },
  { value: 'orders', label: 'Orders' },
  { value: 'support', label: 'Customer support' },
  { value: 'account', label: 'Your account' },
];
const CATEGORY_OF = {
  inquiry: 'inquiries',
  deal: 'sales',
  proposal: 'sales',
  lead: 'leads',
  demo: 'demos',
  order: 'orders',
  ticket: 'support',
  account: 'account',
};
const DEFAULT_PREFS = { muted: [], toasts: true, sound: false, desktop: false };

const prefsOf = (user) => ({ ...DEFAULT_PREFS, ...(user?.notificationPrefs || {}) });
const name = (p) => (p ? [p.firstName, p.lastName].filter(Boolean).join(' ') || p.email : '');
const brandLabel = (v) => brands.find((b) => b.value === v)?.label || v;
const money = (n, currency = 'USD') =>
  `${currency === 'USD' ? '$' : `${currency} `}${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const plain = (r) => (r?.toJSON ? r.toJSON() : r || {});

/** Active people whose role grants `permission`, with their preferences. */
const usersWith = async (permission) => {
  const users = await User.findAll({
    where: { isActive: true },
    attributes: ['id', 'notificationPrefs'],
    include: [{ model: Role, as: 'role', attributes: ['permissions'] }],
  });
  return users.filter((u) => hasPermission(u.role?.permissions, permission));
};

/**
 * Create notifications and push them live. Never throws: a notification must not break the
 * action that caused it.
 *   to: user id(s) and/or { permission: 'demos:assign' }   (several are merged, duplicates dropped)
 *   type: '<subject>.<event>' (subject picks the category), title, body, link, entity { type, id }
 *   actor: the user who did it (excluded from recipients; shown as "by …")
 */
const notify = async ({ to, type, title, body = null, link = null, entity = null, actor = null, actorName = null }) => {
  try {
    const category = CATEGORY_OF[type.split('.')[0]] || 'account';
    const targets = (Array.isArray(to) ? to : [to]).filter(Boolean);
    const ids = new Set();
    const people = [];
    for (const t of targets) {
      const found = typeof t === 'string' ? await User.findAll({ where: { id: t, isActive: true }, attributes: ['id', 'notificationPrefs'] }) : await usersWith(t.permission);
      found.forEach((u) => {
        if (!ids.has(u.id)) {
          ids.add(u.id);
          people.push(u);
        }
      });
    }
    const recipients = people.filter((u) => u.id !== actor?.id && !prefsOf(u).muted.includes(category));
    if (!recipients.length) return [];
    const rows = await Notification.bulkCreate(
      recipients.map((u) => ({
        userId: u.id,
        type,
        category,
        title: title.slice(0, 200),
        body: body ? String(body).slice(0, 500) : null,
        link,
        entityType: entity?.type || null,
        entityId: entity?.id || null,
        actorId: actor?.id || null,
        actorName: actor ? name(actor) : actorName,
      })),
      { returning: true }
    );
    await Promise.all(rows.map((n) => realtime.publish(n.userId, { type: 'notification', data: n.toJSON() })));
    return rows;
  } catch (err) {
    logger.error(`Notifications: could not create "${type}": ${err.message}`);
    return [];
  }
};

/** Wording + link for "X assigned to you", per kind of record. */
const describe = (kind, record) => {
  const r = plain(record);
  const ref = r.reference || '';
  switch (kind) {
    case 'inquiry':
      return { type: 'inquiry.assigned', title: `Inquiry ${ref} assigned to you`, body: [r.subject, name(r.contact)].filter(Boolean).join(' · '), link: `/inquiries/${r.inbox?.key || 'all'}/${r.id}`, entity: { type: 'inquiry', id: r.id } };
    case 'deal':
      return { type: 'deal.assigned', title: `Deal ${ref} assigned to you`, body: [r.title, r.value ? money(r.value, r.currency) : null].filter(Boolean).join(' · '), link: `/sales/${r.id}`, entity: { type: 'deal', id: r.id } };
    case 'demo':
      return { type: 'demo.assigned', title: `Demo ${ref} assigned to you`, body: [r.brand ? `${brandLabel(r.brand)} demo` : 'Demo', name(r.contact)].filter(Boolean).join(' for '), link: `/demos?booking=${r.id}`, entity: { type: 'booking', id: r.id } };
    case 'order':
      return { type: 'order.assigned', title: `Order ${ref} assigned to you`, body: [name(r.contact), r.total !== undefined ? money(r.total, r.currency) : null].filter(Boolean).join(' · '), link: `/orders/${r.id}`, entity: { type: 'order', id: r.id } };
    case 'ticket':
      return { type: 'ticket.assigned', title: `Ticket ${ref} assigned to you`, body: [r.subject, name(r.contact)].filter(Boolean).join(' · '), link: `/support/${r.id}`, entity: { type: 'ticket', id: r.id } };
    default:
      return { type: 'account.assigned', title: `${ref} assigned to you` };
  }
};

/**
 * The "assigned to you" moment, used by every module: the email it always sent, plus the in-app
 * notification. data: { kind, record, assignee, assignedBy (null = automatic) }.
 */
const assignedToYou = async (email, data) => {
  const sent = emailService.send('assignedToYou', email, data);
  if (data.assignee?.id) {
    await notify({
      to: data.assignee.id,
      ...describe(data.kind, data.record),
      actor: data.assignedBy || null,
      actorName: data.assignedBy ? null : 'Automatic',
    });
  }
  return sent;
};

/* ----------------------------------------------------------------------------
 * Reading, marking, preferences (always the signed-in person's own)
 * ------------------------------------------------------------------------- */

const unreadCount = (userId) => Notification.count({ where: { userId, readAt: null } });

/** filter: { status: 'unread' | 'all', category, since (ISO: only newer — catching up after a reconnect) } */
const listNotifications = async (userId, filter = {}, options = {}) => {
  const where = { userId };
  if (filter.status === 'unread') where.readAt = null;
  if (filter.category) where.category = filter.category;
  if (filter.since) where.createdAt = { [Op.gt]: filter.since };
  const [page, unread] = await Promise.all([
    Notification.paginate(where, { sortBy: 'createdAt:desc', ...options }),
    unreadCount(userId),
  ]);
  return { ...page, results: page.results.map((n) => n.toJSON()), unreadCount: unread };
};

/** Tell the person's other open tabs the unread count changed (read on one device → badge drops everywhere). */
const pushCount = async (userId) => {
  const count = await unreadCount(userId);
  await realtime.publish(userId, { type: 'count', data: { unreadCount: count } });
  return count;
};

/** ids: specific notifications, or all = true. read = false marks them unread again. */
const markRead = async (userId, { ids, all = false, read = true }) => {
  const where = { userId, ...(all ? {} : { id: { [Op.in]: ids || [] } }), ...(read ? { readAt: null } : { readAt: { [Op.ne]: null } }) };
  const [changed] = await Notification.update({ readAt: read ? new Date() : null }, { where });
  return { changed, unreadCount: await pushCount(userId) };
};

const deleteNotifications = async (userId, { ids, read = false }) => {
  const where = { userId, ...(read ? { readAt: { [Op.ne]: null } } : { id: { [Op.in]: ids || [] } }) };
  const deleted = await Notification.destroy({ where });
  return { deleted, unreadCount: await pushCount(userId) };
};

const getPreferences = async (userId) => {
  const user = await User.findByPk(userId, { attributes: ['id', 'notificationPrefs'] });
  return { ...prefsOf(user), categories: CATEGORIES };
};

const updatePreferences = async (userId, body) => {
  const user = await User.findByPk(userId);
  if (!user) throw new ApiError(httpStatus.NOT_FOUND, 'User not found');
  const next = { ...prefsOf(user) };
  ['toasts', 'sound', 'desktop'].forEach((k) => {
    if (body[k] !== undefined) next[k] = body[k];
  });
  if (body.muted) next.muted = [...new Set(body.muted)].filter((c) => CATEGORIES.some((x) => x.value === c));
  await user.update({ notificationPrefs: next }, { hooks: false });
  return { ...next, categories: CATEGORIES };
};

/** Housekeeping: read notifications older than `days` go (keeps the table small). */
const prune = (days = 90) =>
  Notification.destroy({ where: { readAt: { [Op.ne]: null }, createdAt: { [Op.lt]: new Date(Date.now() - days * 864e5) } } });

module.exports = {
  CATEGORIES,
  notify,
  assignedToYou,
  unreadCount,
  listNotifications,
  markRead,
  deleteNotifications,
  getPreferences,
  updatePreferences,
  prune,
  money,
  name,
};

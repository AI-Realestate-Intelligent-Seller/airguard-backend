const { Op, fn, col } = require('sequelize');
const { status: httpStatus } = require('http-status');
const { NewsletterSubscription, Contact, sequelize } = require('../models');
const ApiError = require('../utils/ApiError');
const { normalize } = require('../utils/records');
const { activityActions, entityTypes } = require('../config/activity');
const activityService = require('./activity.service');
const emailService = require('./email.service');
const cache = require('./cache.service');

// required lazily: lead → deal → … services load after this one
// eslint-disable-next-line global-require
const leadService = () => require('./lead.service');

const subscriberEntity = (s) => ({ type: entityTypes.SUBSCRIBER, id: s.id, label: s.email });
const contactInclude = { model: Contact, as: 'contact', attributes: ['id', 'firstName', 'lastName', 'email'] };

const findContactId = async (email, transaction) =>
  (await Contact.findOne({ where: { email }, attributes: ['id'], transaction }))?.id ?? null;

const getSubscriberOrFail = async (id) => {
  const sub = await NewsletterSubscription.findByPk(id, { include: [contactInclude] });
  if (!sub) throw new ApiError(httpStatus.NOT_FOUND, 'Subscriber not found');
  return sub;
};

const buildWhere = (filter = {}) => {
  const where = {};
  if (filter.status) where.status = filter.status;
  if (filter.source) where.source = filter.source;
  if (filter.search) {
    const term = `%${filter.search}%`;
    where[Op.or] = [{ email: { [Op.iLike]: term } }, { firstName: { [Op.iLike]: term } }];
  }
  return where;
};

const querySubscribers = (filter, options = {}) =>
  NewsletterSubscription.paginate(buildWhere(filter), {
    sortBy: 'subscribedAt:desc',
    ...options,
    include: [contactInclude],
  });

/** All matching rows (for CSV export); `ids` = only those (multi-select). */
const listForExport = ({ ids, ...filter }) =>
  NewsletterSubscription.findAll({
    where: { ...buildWhere(filter), ...(ids?.length && { id: { [Op.in]: ids } }) },
    order: [['subscribedAt', 'DESC']],
    limit: 50000,
  });

/**
 * Totals + a daily series for the last `days` days:
 *   [{ date: 'YYYY-MM-DD', subscribed: n, unsubscribed: n, total: running subscribed count at day end }]
 */
const computeStats = async (days = 30) => {
  const since = new Date(Date.now() - days * 864e5);
  const [byStatus, bySource, [{ newCount, lostCount }], series] = await Promise.all([
    NewsletterSubscription.findAll({
      attributes: ['status', [fn('COUNT', col('id')), 'count']],
      group: ['status'],
      raw: true,
    }),
    NewsletterSubscription.findAll({
      attributes: ['source', [fn('COUNT', col('id')), 'count']],
      where: { status: 'subscribed' },
      group: ['source'],
      raw: true,
    }),
    sequelize.query(
      `SELECT COUNT(*) FILTER (WHERE subscribed_at >= :since)::int AS "newCount",
              COUNT(*) FILTER (WHERE unsubscribed_at >= :since)::int AS "lostCount"
         FROM newsletter_subscriptions`,
      { replacements: { since }, type: sequelize.QueryTypes.SELECT }
    ),
    sequelize.query(
      `WITH days AS (
         SELECT generate_series(date_trunc('day', now()) - (:days - 1) * interval '1 day', date_trunc('day', now()), interval '1 day') AS day
       )
       SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
              (SELECT COUNT(*) FROM newsletter_subscriptions s WHERE s.subscribed_at >= d.day AND s.subscribed_at < d.day + interval '1 day')::int AS subscribed,
              (SELECT COUNT(*) FROM newsletter_subscriptions s WHERE s.unsubscribed_at >= d.day AND s.unsubscribed_at < d.day + interval '1 day')::int AS unsubscribed,
              (SELECT COUNT(*) FROM newsletter_subscriptions s
                 WHERE s.subscribed_at < d.day + interval '1 day'
                   AND (s.status = 'subscribed' OR s.unsubscribed_at >= d.day + interval '1 day'))::int AS total
         FROM days d ORDER BY d.day`,
      { replacements: { days }, type: sequelize.QueryTypes.SELECT }
    ),
  ]);
  const counts = Object.fromEntries(byStatus.map((r) => [r.status, Number(r.count)]));
  return {
    subscribed: counts.subscribed || 0,
    unsubscribed: counts.unsubscribed || 0,
    newInPeriod: newCount,
    lostInPeriod: lostCount,
    days,
    bySource: bySource.map((r) => ({ source: r.source, count: Number(r.count) })).sort((a, b) => b.count - a.count),
    series,
  };
};

/* ----------------------------------------------------------------------------
 * Mutations (all audited)
 * ------------------------------------------------------------------------- */

/** Staff adding an address. Someone who unsubscribed must not be silently re-added. */
const addSubscriber = async (rawBody, ctx = {}) => {
  const body = normalize(rawBody);
  const existing = await NewsletterSubscription.findOne({ where: { email: body.email } });
  if (existing?.status === 'subscribed') throw new ApiError(httpStatus.CONFLICT, 'This email is already subscribed');
  if (existing) {
    throw new ApiError(
      httpStatus.CONFLICT,
      'This email unsubscribed earlier. Only resubscribe them if they asked you to (use Resubscribe on their row).'
    );
  }
  const sub = await NewsletterSubscription.create({ ...body, contactId: await findContactId(body.email) });
  await activityService.log(ctx, {
    action: activityActions.SUBSCRIBER_ADDED,
    description: `added ${sub.email} to the newsletter`,
    entity: subscriberEntity(sub),
    metadata: { source: sub.source },
  });
  return getSubscriberOrFail(sub.id);
};

const unsubscribe = async (sub, reason, ctx, actorLabel) => {
  if (sub.status === 'unsubscribed') return sub;
  sub.set({ status: 'unsubscribed', unsubscribedAt: new Date(), unsubscribeReason: reason || null });
  await sub.save();
  await activityService.log(ctx, {
    action: activityActions.SUBSCRIBER_UNSUBSCRIBED,
    actorLabel,
    description: `unsubscribed ${sub.email}`,
    entity: subscriberEntity(sub),
    metadata: reason ? { reason } : undefined,
  });
  return sub;
};

const resubscribe = async (sub, ctx, { source, actorLabel, consentIp } = {}) => {
  if (sub.status === 'subscribed') return sub;
  sub.set({
    status: 'subscribed',
    subscribedAt: new Date(),
    unsubscribedAt: null,
    unsubscribeReason: null,
    unsubscribeToken: NewsletterSubscription.newToken(),
    ...(source && { source }),
    ...(consentIp && { consentIp }),
  });
  await sub.save();
  await activityService.log(ctx, {
    action: activityActions.SUBSCRIBER_RESUBSCRIBED,
    actorLabel,
    description: `resubscribed ${sub.email}`,
    entity: subscriberEntity(sub),
  });
  return sub;
};

const setSubscriberStatus = async (id, { status, reason }, ctx = {}) => {
  const sub = await getSubscriberOrFail(id);
  if (status === 'unsubscribed') await unsubscribe(sub, reason, ctx);
  else await resubscribe(sub, ctx);
  return getSubscriberOrFail(id);
};

const updateSubscriber = async (id, rawBody) => {
  const sub = await getSubscriberOrFail(id);
  sub.set(normalize(rawBody));
  await sub.save();
  return getSubscriberOrFail(id);
};

/** Permanent erase (e.g. a data-removal request). */
const deleteSubscriber = async (id, ctx = {}) => {
  const sub = await getSubscriberOrFail(id);
  const entity = subscriberEntity(sub);
  await sub.destroy();
  await activityService.log(ctx, {
    action: activityActions.SUBSCRIBER_DELETED,
    description: `erased ${entity.label} from the newsletter`,
    entity,
  });
};

/** Erase several subscribers at once (multi-select). Returns { deleted }. */
const deleteSubscribers = async (ids, ctx = {}) => {
  const subs = await NewsletterSubscription.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['id', 'email'] });
  if (!subs.length) return { deleted: 0 };
  await NewsletterSubscription.destroy({ where: { id: { [Op.in]: subs.map((s) => s.id) } } });
  await activityService.log(ctx, {
    action: activityActions.SUBSCRIBER_DELETED,
    description: `erased ${subs.length} ${subs.length === 1 ? 'subscriber' : 'subscribers'} from the newsletter`,
    metadata: { emails: subs.map((s) => s.email).join(', ').slice(0, 2000) },
  });
  return { deleted: subs.length };
};

/* ----------------------------------------------------------------------------
 * Public (website)
 * ------------------------------------------------------------------------- */

/** Idempotent: new → created, unsubscribed → resubscribed (they opted in themselves), subscribed → no-op. */
const publicSubscribe = async ({ email, firstName, source = 'website' }, ctx = {}) => {
  const existing = await NewsletterSubscription.findOne({ where: { email } });
  if (existing) {
    if (existing.status === 'unsubscribed') {
      await resubscribe(existing, ctx, { source, actorLabel: 'Website', consentIp: ctx.ip });
      await emailService.send('newsletterWelcome', existing.email, { subscription: existing });
      await leadService().fromNewsletter({ email: existing.email, firstName: firstName || existing.firstName });
    }
    if (firstName && !existing.firstName) await existing.update({ firstName });
    return;
  }
  const sub = await NewsletterSubscription.create({
    email,
    firstName: firstName || null,
    source,
    consentIp: ctx.ip ?? null,
    contactId: await findContactId(email),
  });
  await activityService.log(ctx, {
    action: activityActions.SUBSCRIBER_SIGNED_UP,
    actorLabel: 'Website',
    description: `${sub.email} signed up for the newsletter`,
    entity: subscriberEntity(sub),
    metadata: { source },
  });
  await emailService.send('newsletterWelcome', sub.email, { subscription: sub });
  // marketing follows up on new sign-ups (skipped when they already have an open lead or deal)
  await leadService().fromNewsletter({ email: sub.email, firstName: sub.firstName });
};

/** One-click unsubscribe link: /unsubscribe?token=… */
const publicUnsubscribe = async ({ token, reason }, ctx = {}) => {
  const sub = await NewsletterSubscription.findOne({ where: { unsubscribeToken: token } });
  if (!sub) throw new ApiError(httpStatus.NOT_FOUND, 'This unsubscribe link is invalid or has expired');
  await unsubscribe(sub, reason, ctx, 'Website');
  return sub;
};

/** 4 aggregate queries including a daily series; keyed by the window requested. */
const getStats = cache.cached((days = 30) => `newsletter:stats:${days}`, { tags: ['newsletter'] }, computeStats);

module.exports = {
  deleteSubscribers,
  querySubscribers,
  listForExport,
  getStats,
  getSubscriberOrFail,
  // every write below drops the 'newsletter' tag once it succeeds
  ...cache.invalidating(['newsletter'], {
    addSubscriber,
    setSubscriberStatus,
    updateSubscriber,
    deleteSubscriber,
    publicSubscribe,
    publicUnsubscribe,
  }),
};

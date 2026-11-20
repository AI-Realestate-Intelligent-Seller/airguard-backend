const { QueryTypes } = require('sequelize');
const { sequelize } = require('../models');
const config = require('../config/config');
const { OPEN_DEAL_STAGES, OPEN_LEAD_STATUSES, OPEN_INQUIRY_STATUSES, OPEN_ORDER_STATUSES, dealStages } = require('../config/enums');

/**
 * Super-admin overview: one call, every module. Periods follow the business's clock (Chicago),
 * and each headline number comes with the same-length period before it for the change.
 * Queries run in parallel; each is a single aggregate, so it stays fast on a remote database.
 */

const TZ = 'America/Chicago';
const DEAD_ORDER = ['cancelled', 'returned'];
const round = (n) => Math.round((Number(n) || 0) * 100) / 100;
const int = (n) => Number(n) || 0;

const q = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

/** { current, previous, change (% vs previous, null when there was nothing before) } */
const compare = (current, previous) => ({
  current: round(current),
  previous: round(previous),
  change: Number(previous) ? Math.round(((current - previous) / previous) * 1000) / 10 : null,
});

/**
 * @param {number} days - 7 | 30 | 90 | 365
 */
const getOverview = async (days = 30) => {
  const now = new Date();
  const start = new Date(now.getTime() - days * 864e5);
  const prevStart = new Date(start.getTime() - days * 864e5);
  const unit = days > 90 ? 'week' : 'day';
  const r = { start, prevStart, days, tz: TZ, unit, dead: DEAD_ORDER, openDeals: OPEN_DEAL_STAGES, openLeads: OPEN_LEAD_STATUSES };

  const [
    [orders],
    [deals],
    [leads],
    [inquiries],
    [people],
    series,
    byBrand,
    topProducts,
    pipeline,
    leadStatus,
    leadSources,
    orderStatus,
    inboxes,
    roles,
    team,
    [other],
  ] = await Promise.all([
    // orders: revenue, count, average, still to pay
    q(
      `SELECT COALESCE(SUM(total) FILTER (WHERE placed_at >= :start), 0) AS revenue,
              COALESCE(SUM(total) FILTER (WHERE placed_at < :start), 0) AS "prevRevenue",
              COUNT(*) FILTER (WHERE placed_at >= :start)::int AS count,
              COUNT(*) FILTER (WHERE placed_at < :start)::int AS "prevCount",
              COUNT(*) FILTER (WHERE placed_at >= :start AND source = 'website')::int AS website,
              (SELECT COALESCE(SUM(GREATEST(total - amount_paid, 0)), 0) FROM orders
                WHERE status NOT IN (:dead) AND payment_status IN ('unpaid', 'partially_paid')) AS "balanceDue",
              (SELECT COUNT(*)::int FROM orders WHERE status IN ('confirmed', 'processing')) AS "toShip"
         FROM orders WHERE status NOT IN (:dead) AND placed_at >= :prevStart`,
      r
    ),
    // deals: won value / count in the period (vs before), open pipeline, win rate
    q(
      `SELECT COALESCE(SUM(value) FILTER (WHERE stage = 'won' AND closed_at >= :start), 0) AS "wonValue",
              COALESCE(SUM(value) FILTER (WHERE stage = 'won' AND closed_at >= :prevStart AND closed_at < :start), 0) AS "prevWonValue",
              COUNT(*) FILTER (WHERE stage = 'won' AND closed_at >= :start)::int AS won,
              COUNT(*) FILTER (WHERE stage = 'won' AND closed_at >= :start AND won_online)::int AS "wonOnline",
              COUNT(*) FILTER (WHERE stage = 'lost' AND closed_at >= :start)::int AS lost,
              COUNT(*) FILTER (WHERE stage = 'won' AND closed_at >= :start AND NOT won_online)::int AS "teamWon",
              COUNT(*) FILTER (WHERE stage IN (:openDeals))::int AS open,
              COALESCE(SUM(value) FILTER (WHERE stage IN (:openDeals)), 0) AS "openValue",
              COUNT(*) FILTER (WHERE stage IN (:openDeals) AND next_step_at < now())::int AS overdue,
              COUNT(*) FILTER (WHERE created_at >= :start)::int AS created,
              COUNT(*) FILTER (WHERE created_at >= :prevStart AND created_at < :start)::int AS "prevCreated"
         FROM deals`,
      r
    ),
    // leads
    q(
      `SELECT COUNT(*) FILTER (WHERE created_at >= :start)::int AS created,
              COUNT(*) FILTER (WHERE created_at >= :prevStart AND created_at < :start)::int AS "prevCreated",
              COUNT(*) FILTER (WHERE status = 'converted' AND converted_at >= :start)::int AS converted,
              COUNT(*) FILTER (WHERE status IN (:openLeads))::int AS open
         FROM leads`,
      r
    ),
    // inquiries: volume, open, first-response time (median minutes, period)
    q(
      `SELECT COUNT(*) FILTER (WHERE created_at >= :start)::int AS created,
              COUNT(*) FILTER (WHERE created_at >= :prevStart AND created_at < :start)::int AS "prevCreated",
              COUNT(*) FILTER (WHERE status IN ('new', 'open', 'pending'))::int AS open,
              COUNT(*) FILTER (WHERE status = 'new' AND assignee_id IS NULL)::int AS unassigned,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM first_response_at - created_at) / 60)
                FILTER (WHERE created_at >= :start AND first_response_at IS NOT NULL) AS "medianFirstResponse"
         FROM inquiries`,
      r
    ),
    // people
    q(
      `SELECT COUNT(*) FILTER (WHERE is_active)::int AS active,
              COUNT(*) FILTER (WHERE NOT is_active)::int AS inactive,
              COUNT(*) FILTER (WHERE is_active AND last_active_at >= now() - interval '1 day')::int AS "activeToday",
              COUNT(*) FILTER (WHERE is_active AND last_active_at >= :start)::int AS "activeInPeriod",
              COUNT(*) FILTER (WHERE created_at >= :start)::int AS joined
         FROM users`,
      r
    ),
    // one row per day (or week) of the period: revenue, orders, new leads, inquiries, deals won
    q(
      `WITH buckets AS (
         SELECT generate_series(
                  date_trunc(:unit, (now() AT TIME ZONE :tz) - make_interval(days => :days - 1)),
                  date_trunc(:unit, now() AT TIME ZONE :tz),
                  ('1 ' || :unit)::interval) AS b),
       o AS (SELECT date_trunc(:unit, placed_at AT TIME ZONE :tz) AS b, SUM(total) AS revenue, COUNT(*) AS n
               FROM orders WHERE status NOT IN (:dead) AND placed_at >= :prevStart GROUP BY 1),
       l AS (SELECT date_trunc(:unit, created_at AT TIME ZONE :tz) AS b, COUNT(*) AS n FROM leads WHERE created_at >= :prevStart GROUP BY 1),
       i AS (SELECT date_trunc(:unit, created_at AT TIME ZONE :tz) AS b, COUNT(*) AS n FROM inquiries WHERE created_at >= :prevStart GROUP BY 1),
       w AS (SELECT date_trunc(:unit, closed_at AT TIME ZONE :tz) AS b, COUNT(*) AS n, SUM(value) AS v
               FROM deals WHERE stage = 'won' AND closed_at >= :prevStart GROUP BY 1)
       SELECT to_char(buckets.b, 'YYYY-MM-DD') AS date,
              COALESCE(o.revenue, 0) AS revenue, COALESCE(o.n, 0)::int AS orders,
              COALESCE(l.n, 0)::int AS leads, COALESCE(i.n, 0)::int AS inquiries,
              COALESCE(w.n, 0)::int AS won, COALESCE(w.v, 0) AS "wonValue"
         FROM buckets
         LEFT JOIN o ON o.b = buckets.b LEFT JOIN l ON l.b = buckets.b
         LEFT JOIN i ON i.b = buckets.b LEFT JOIN w ON w.b = buckets.b
        ORDER BY buckets.b`,
      r
    ),
    // revenue per brand in the period
    q(
      `SELECT COALESCE(oi.brand, 'none') AS brand, SUM(oi.line_total) AS revenue, SUM(oi.quantity)::int AS units
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE o.status NOT IN (:dead) AND o.placed_at >= :start
        GROUP BY 1 ORDER BY 2 DESC`,
      r
    ),
    // best sellers in the period
    q(
      `SELECT oi.name, oi.brand, SUM(oi.quantity)::int AS units, SUM(oi.line_total) AS revenue, COUNT(DISTINCT o.id)::int AS orders
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE o.status NOT IN (:dead) AND o.placed_at >= :start
        GROUP BY oi.name, oi.brand ORDER BY revenue DESC, units DESC LIMIT 8`,
      r
    ),
    // open pipeline by stage
    q(
      `SELECT stage, COUNT(*)::int AS count, COALESCE(SUM(value), 0) AS value
         FROM deals WHERE stage IN (:openDeals) GROUP BY stage`,
      r
    ),
    q(`SELECT status, COUNT(*)::int AS count FROM leads GROUP BY status`, r),
    q(`SELECT source, COUNT(*)::int AS count FROM leads WHERE created_at >= :start GROUP BY source ORDER BY 2 DESC`, r),
    q(`SELECT status, COUNT(*)::int AS count FROM orders WHERE status IN (:openOrders) GROUP BY status`, { ...r, openOrders: OPEN_ORDER_STATUSES }),
    // inquiries per inbox in the period, with what's still open
    q(
      `SELECT b.name, b.key, COUNT(q.id) FILTER (WHERE q.created_at >= :start)::int AS created,
              COUNT(q.id) FILTER (WHERE q.status IN (:openInquiries))::int AS open
         FROM inquiry_inboxes b LEFT JOIN inquiries q ON q.inbox_id = b.id
        WHERE b.is_active GROUP BY b.id, b.name, b.key, b.sort_order ORDER BY b.sort_order`,
      { ...r, openInquiries: OPEN_INQUIRY_STATUSES }
    ),
    // team size per role
    q(
      `SELECT r.name, r.color, COUNT(u.id)::int AS count
         FROM roles r LEFT JOIN users u ON u.role_id = r.id AND u.is_active
        GROUP BY r.id, r.name, r.color HAVING COUNT(u.id) > 0 ORDER BY 3 DESC, 1`,
      r
    ),
    // sales team: won in the period, open pipeline, overdue follow-ups
    q(
      `SELECT u.id, u.first_name AS "firstName", u.last_name AS "lastName", u.email, u.avatar_id AS "avatarId",
              COUNT(d.id) FILTER (WHERE d.stage = 'won' AND d.closed_at >= :start)::int AS won,
              COALESCE(SUM(d.value) FILTER (WHERE d.stage = 'won' AND d.closed_at >= :start), 0) AS "wonValue",
              COUNT(d.id) FILTER (WHERE d.stage IN (:openDeals))::int AS open,
              COALESCE(SUM(d.value) FILTER (WHERE d.stage IN (:openDeals)), 0) AS "openValue",
              COUNT(d.id) FILTER (WHERE d.stage IN (:openDeals) AND d.next_step_at < now())::int AS overdue
         FROM users u JOIN deals d ON d.owner_id = u.id
        GROUP BY u.id ORDER BY "wonValue" DESC, open DESC LIMIT 8`,
      r
    ),
    // the rest of the workspace
    q(
      `SELECT (SELECT COUNT(*)::int FROM bookings WHERE status = 'scheduled' AND scheduled_at >= now()) AS "upcomingDemos",
              (SELECT COUNT(*)::int FROM bookings WHERE status = 'requested') AS "demoRequests",
              (SELECT COUNT(*)::int FROM support_tickets WHERE status IN ('new', 'open', 'pending')) AS "openTickets",
              (SELECT COUNT(*)::int FROM newsletter_subscriptions WHERE status = 'subscribed') AS subscribers,
              (SELECT COUNT(*)::int FROM newsletter_subscriptions WHERE subscribed_at >= :start) AS "newSubscribers",
              (SELECT COUNT(*)::int FROM products WHERE status = 'published') AS "publishedProducts",
              (SELECT COUNT(*)::int FROM proposals WHERE status = 'sent' AND sent_at >= :start) AS "proposalsSent",
              (SELECT COUNT(*)::int FROM proposals WHERE status = 'scheduled') AS "proposalsScheduled",
              (SELECT COUNT(*)::int FROM activity_logs WHERE action = 'auth.login_failed' AND created_at >= :start) AS "failedSignIns"`,
      r
    ),
  ]);

  const decided = int(deals.teamWon) + int(deals.lost);
  return {
    range: { days, from: start, to: now, unit, currency: config.orders.currency, timezone: TZ },
    kpis: {
      revenue: compare(orders.revenue, orders.prevRevenue),
      orders: compare(orders.count, orders.prevCount),
      averageOrder: compare(orders.count ? orders.revenue / orders.count : 0, orders.prevCount ? orders.prevRevenue / orders.prevCount : 0),
      wonValue: compare(deals.wonValue, deals.prevWonValue),
      newDeals: compare(deals.created, deals.prevCreated),
      newLeads: compare(leads.created, leads.prevCreated),
      inquiries: compare(inquiries.created, inquiries.prevCreated),
    },
    series: series.map((s) => ({
      date: s.date,
      revenue: round(s.revenue),
      orders: int(s.orders),
      leads: int(s.leads),
      inquiries: int(s.inquiries),
      won: int(s.won),
      wonValue: round(s.wonValue),
    })),
    sales: {
      websiteOrders: int(orders.website),
      balanceDue: round(orders.balanceDue),
      toShip: int(orders.toShip),
      byBrand: byBrand.map((b) => ({ brand: b.brand === 'none' ? null : b.brand, revenue: round(b.revenue), units: int(b.units) })),
      topProducts: topProducts.map((p) => ({ ...p, revenue: round(p.revenue) })),
      openOrdersByStatus: Object.fromEntries(orderStatus.map((o) => [o.status, o.count])),
    },
    pipeline: {
      open: int(deals.open),
      openValue: round(deals.openValue),
      overdue: int(deals.overdue),
      won: int(deals.won),
      wonOnline: int(deals.wonOnline),
      lost: int(deals.lost),
      winRate: decided ? Math.round((int(deals.teamWon) / decided) * 100) : null,
      byStage: OPEN_DEAL_STAGES.map((stage) => {
        const row = pipeline.find((p) => p.stage === stage);
        return {
          stage,
          count: row?.count || 0,
          value: round(row?.value),
          probability: dealStages.find((s) => s.value === stage)?.probability ?? 0,
        };
      }),
      team: team.map((t) => ({ ...t, wonValue: round(t.wonValue), openValue: round(t.openValue) })),
    },
    leads: {
      open: int(leads.open),
      converted: int(leads.converted),
      byStatus: Object.fromEntries(leadStatus.map((l) => [l.status, l.count])),
      bySource: leadSources,
    },
    inquiries: {
      open: int(inquiries.open),
      unassigned: int(inquiries.unassigned),
      medianFirstResponseMinutes: inquiries.medianFirstResponse === null ? null : Math.round(inquiries.medianFirstResponse),
      byInbox: inboxes,
    },
    people: { ...people, byRole: roles },
    workspace: other,
  };
};

module.exports = { getOverview };

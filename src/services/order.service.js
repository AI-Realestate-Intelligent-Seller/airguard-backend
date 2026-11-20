const { Op, fn, col, literal, where: sqlWhere } = require('sequelize');
const { status: httpStatus } = require('http-status');
const {
  Order,
  OrderItem,
  Shipment,
  Contact,
  User,
  Inquiry,
  InquiryInbox,
  InquiryMessage,
  Booking,
  sequelize,
} = require('../models');
const ApiError = require('../utils/ApiError');
const config = require('../config/config');
const { normalize, applyChanges, parseReference, personName } = require('../utils/records');
const { activityActions, entityTypes } = require('../config/activity');
const {
  OPEN_ORDER_STATUSES,
  ORDER_TRANSITIONS,
  ACTIVE_SHIPMENT_STATUSES,
  orderStatuses,
  shipmentCarriers,
  shipmentStatuses,
} = require('../config/enums');
const activityService = require('./activity.service');
const emailService = require('./email.service');
const notificationService = require('./notification.service');
const contactService = require('./contact.service');
const productService = require('./product.service');
const dealService = require('./deal.service');
const { assertAssignable, userSummaryAttributes } = require('./staff.service');
const cache = require('./cache.service');

/* ----------------------------------------------------------------------------
 * Includes
 * ------------------------------------------------------------------------- */

const contactInclude = () => ({
  model: Contact,
  as: 'contact',
  attributes: ['id', 'firstName', 'lastName', 'email', 'phone', 'jobTitle'],
  include: [{ ...contactService.organizationInclude }],
});
const ownerInclude = () => ({ model: User, as: 'owner', attributes: userSummaryAttributes });
// separate queries: lists paginate on orders only
const itemsInclude = () => ({ model: OrderItem, as: 'items', separate: true, order: [['position', 'ASC']] });
const shipmentsInclude = () => ({ model: Shipment, as: 'shipments', separate: true, order: [['createdAt', 'ASC']] });
const detailIncludes = () => [
  contactInclude(),
  ownerInclude(),
  { model: User, as: 'createdBy', attributes: userSummaryAttributes },
  {
    model: Inquiry,
    as: 'inquiry',
    attributes: ['id', 'number', 'subject', 'status'],
    include: [{ model: InquiryInbox, as: 'inbox', attributes: ['id', 'key', 'name'] }],
  },
  { model: Booking, as: 'booking', attributes: ['id', 'number', 'status'] },
  itemsInclude(),
  shipmentsInclude(),
];

const DETAIL_FIELDS = ['currency', 'customerNote', 'notes', 'placedAt', 'source'];
const MAX_ITEMS = 100;
/** Shipments that no longer count towards what was sent (the units can ship again). */
const VOID_SHIPMENT_STATUSES = ['failed', 'returned'];

const label = (list, v) => list.find((o) => o.value === v)?.label || v;
const orderEntity = (o, contact) => ({
  type: entityTypes.ORDER,
  id: o.id,
  label: `${o.reference} · ${personName(contact || o.contact) || 'Unknown'}`,
});
const round = (n) => Math.round((Number(n) || 0) * 100) / 100;

/* ----------------------------------------------------------------------------
 * Fulfilment: how many units have shipped / been delivered
 * ------------------------------------------------------------------------- */

/** { totalUnits, shippedUnits, deliveredUnits, remaining: Map(orderItemId → units not yet shipped) } */
const fulfilment = (items = [], shipments = []) => {
  const shipped = new Map();
  const delivered = new Map();
  shipments
    .filter((s) => !VOID_SHIPMENT_STATUSES.includes(s.status))
    .forEach((s) =>
      (s.items || []).forEach(({ orderItemId, quantity }) => {
        shipped.set(orderItemId, (shipped.get(orderItemId) || 0) + quantity);
        if (s.status === 'delivered') delivered.set(orderItemId, (delivered.get(orderItemId) || 0) + quantity);
      })
    );
  // a shipment still being prepared has its units reserved, but they aren't "on the way" yet
  const dispatched = new Map();
  shipments
    .filter((s) => !VOID_SHIPMENT_STATUSES.includes(s.status) && s.status !== 'pending')
    .forEach((s) =>
      (s.items || []).forEach(({ orderItemId, quantity }) =>
        dispatched.set(orderItemId, (dispatched.get(orderItemId) || 0) + quantity)
      )
    );
  const remaining = new Map(items.map((i) => [i.id, Math.max(0, i.quantity - (shipped.get(i.id) || 0))]));
  const sum = (m) => items.reduce((n, i) => n + Math.min(i.quantity, m.get(i.id) || 0), 0);
  return {
    totalUnits: items.reduce((n, i) => n + i.quantity, 0),
    allocatedUnits: sum(shipped),
    shippedUnits: sum(dispatched),
    deliveredUnits: sum(delivered),
    remaining,
  };
};

/** Order JSON + fulfilment summary (+ remaining units per item) for the CRM. */
const present = (order) => {
  const json = order.toJSON();
  if (json.items && json.shipments) {
    const f = fulfilment(json.items, json.shipments);
    json.fulfilment = {
      totalUnits: f.totalUnits,
      allocatedUnits: f.allocatedUnits,
      shippedUnits: f.shippedUnits,
      deliveredUnits: f.deliveredUnits,
    };
    json.items = json.items.map((i) => ({ ...i, unshipped: f.remaining.get(i.id) ?? i.quantity }));
  }
  if (json.inquiry)
    json.inquiry = {
      id: json.inquiry.id,
      reference: `INQ-${String(json.inquiry.number).padStart(4, '0')}`,
      subject: json.inquiry.subject,
      status: json.inquiry.status,
      inbox: json.inquiry.inbox,
    };
  return json;
};

/* ----------------------------------------------------------------------------
 * Money
 * ------------------------------------------------------------------------- */

/** Items with line totals + order totals. Discount on a line is an amount off that line. */
const priceItems = (items, { discountTotal = 0, shippingFee = 0, taxTotal = 0 }) => {
  const priced = items.map((i) => {
    const quantity = Number(i.quantity);
    const unitPrice = round(i.unitPrice);
    const discount = round(i.discount || 0);
    return { ...i, quantity, unitPrice, discount, lineTotal: round(Math.max(0, quantity * unitPrice - discount)) };
  });
  const subtotal = round(priced.reduce((n, i) => n + i.lineTotal, 0));
  const total = round(Math.max(0, subtotal - round(discountTotal) + round(shippingFee) + round(taxTotal)));
  return {
    items: priced,
    totals: {
      subtotal,
      discountTotal: round(discountTotal),
      shippingFee: round(shippingFee),
      taxTotal: round(taxTotal),
      total,
    },
  };
};

/** unpaid / partially_paid / paid from what was paid (refunded is only ever set on purpose). */
const paymentStatusFor = (amountPaid, total) => {
  const paid = round(amountPaid);
  if (paid <= 0) return 'unpaid';
  return paid + 0.004 >= round(total) ? 'paid' : 'partially_paid';
};

/* ----------------------------------------------------------------------------
 * Queries
 * ------------------------------------------------------------------------- */

const getOrderOrFail = async (id, { transaction } = {}) => {
  const order = await Order.findByPk(id, { include: detailIncludes(), transaction });
  if (!order) throw new ApiError(httpStatus.NOT_FOUND, 'Order not found');
  return order;
};

const getOrderById = async (id) => present(await getOrderOrFail(id));

/** EXISTS (…) with :named values escaped. */
const exists = (sql, replacements) =>
  literal(`EXISTS (${sql.replace(/:(\w+)/g, (_, k) => sequelize.escape(replacements[k]))})`);

/**
 * @param {Object} filter - { search, status ('open' | 'to_ship' | 'in_transit' | value), paymentStatus ('due' | value),
 *   brand, ownerId (uuid | 'unassigned'), source, contactId, inquiryId, bookingId, from, to (placedAt) }
 */
const queryOrders = async (filter = {}, options = {}) => {
  const where = {};
  const and = [];
  if (filter.status === 'open') where.status = { [Op.in]: OPEN_ORDER_STATUSES };
  else if (filter.status === 'to_ship') where.status = { [Op.in]: ['confirmed', 'processing'] };
  else if (filter.status === 'in_transit')
    and.push(
      exists(`SELECT 1 FROM shipments s WHERE s.order_id = "Order"."id" AND s.status IN (:a, :b)`, {
        a: ACTIVE_SHIPMENT_STATUSES[0],
        b: ACTIVE_SHIPMENT_STATUSES[1],
      })
    );
  else if (filter.status) where.status = filter.status;
  if (filter.paymentStatus === 'due') {
    where.paymentStatus = { [Op.in]: ['unpaid', 'partially_paid'] };
    if (!where.status) where.status = { [Op.notIn]: ['cancelled', 'returned'] };
  } else if (filter.paymentStatus) where.paymentStatus = filter.paymentStatus;
  if (filter.ownerId === 'unassigned') where.ownerId = null;
  else if (filter.ownerId) where.ownerId = filter.ownerId;
  ['source', 'contactId', 'inquiryId', 'bookingId'].forEach((k) => {
    if (filter[k]) where[k] = filter[k];
  });
  if (filter.from || filter.to)
    where.placedAt = { ...(filter.from && { [Op.gte]: filter.from }), ...(filter.to && { [Op.lte]: filter.to }) };
  if (filter.brand)
    and.push(
      exists(`SELECT 1 FROM order_items oi WHERE oi.order_id = "Order"."id" AND oi.brand = :brand`, { brand: filter.brand })
    );
  if (filter.search) {
    const term = `%${filter.search}%`;
    const number = parseReference(filter.search, 'ORD');
    where[Op.or] = [
      sqlWhere(fn('concat_ws', ' ', col('contact.first_name'), col('contact.last_name')), { [Op.iLike]: term }),
      sqlWhere(col('contact.email'), { [Op.iLike]: term }),
      sqlWhere(col('contact.phone'), { [Op.iLike]: term }),
      sqlWhere(col('contact->organization.name'), { [Op.iLike]: term }),
      { externalRef: { [Op.iLike]: term } },
      exists(`SELECT 1 FROM order_items oi WHERE oi.order_id = "Order"."id" AND (oi.name ILIKE :t OR oi.sku ILIKE :t)`, {
        t: term,
      }),
      exists(`SELECT 1 FROM shipments s WHERE s.order_id = "Order"."id" AND s.tracking_number ILIKE :t`, { t: term }),
      ...(number ? [{ number }] : []),
    ];
  }
  if (and.length) where[Op.and] = and;
  const page = await Order.paginate(where, {
    sortBy: 'placedAt:desc',
    ...options,
    include: [contactInclude(), ownerInclude(), itemsInclude(), shipmentsInclude()],
  });
  return { ...page, results: page.results.map(present) };
};

const computeOrderStats = async (actor) => {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthAgo = new Date(now.getTime() - 30 * 864e5);
  const live = { [Op.notIn]: ['cancelled', 'returned'] };
  const [toConfirm, toShip, inTransit, deliveredMonth, paymentDue, mine, revenue, byStatus] = await Promise.all([
    Order.count({ where: { status: 'pending' } }),
    Order.count({ where: { status: { [Op.in]: ['confirmed', 'processing'] } } }),
    Shipment.count({ where: { status: { [Op.in]: ACTIVE_SHIPMENT_STATUSES } }, distinct: true, col: 'order_id' }),
    Order.count({ where: { status: 'delivered', deliveredAt: { [Op.gte]: monthAgo } } }),
    Order.count({ where: { status: live, paymentStatus: { [Op.in]: ['unpaid', 'partially_paid'] } } }),
    actor ? Order.count({ where: { ownerId: actor.id, status: { [Op.in]: OPEN_ORDER_STATUSES } } }) : 0,
    Order.findAll({
      attributes: ['currency', [fn('SUM', col('total')), 'total'], [fn('COUNT', col('id')), 'count']],
      where: { status: live, placedAt: { [Op.gte]: monthStart } },
      group: ['currency'],
      raw: true,
    }),
    Order.findAll({ attributes: ['status', [fn('COUNT', col('id')), 'count']], group: ['status'], raw: true }),
  ]);
  return {
    toConfirm,
    toShip,
    inTransit,
    deliveredMonth,
    paymentDue,
    mine,
    // this calendar month, per currency, biggest first
    revenueMonth: revenue
      .map((r) => ({ currency: r.currency, total: round(r.total), count: Number(r.count) }))
      .sort((a, b) => b.total - a.total),
    byStatus: Object.fromEntries(byStatus.map((r) => [r.status, Number(r.count)])),
  };
};

/* ----------------------------------------------------------------------------
 * Helpers for mutations
 * ------------------------------------------------------------------------- */

const notifyOwner = (order, ctx, previousOwnerId) => {
  if (!order.owner || order.ownerId === previousOwnerId || order.ownerId === ctx.actor?.id) return null;
  return notificationService.assignedToYou(order.owner.email, {
    kind: 'order',
    record: present(order),
    assignee: order.owner,
    assignedBy: ctx.actor || null,
  });
};

const emailCustomer = async (order, template, data = {}) => {
  const json = present(order);
  if (!json.contact?.email) return false;
  return !!(await emailService.send(template, json.contact.email, { ...data, order: json }));
};

const resolveOwner = async (ownerId) => {
  if (ownerId) await assertAssignable(ownerId, 'orders:read', 'orders');
  return ownerId ?? null;
};

/** Make sure linked records exist; an order from an inquiry/demo inherits its customer when none is given. */
const resolveLinks = async ({ inquiryId, bookingId }, transaction) => {
  const [inquiry, booking] = await Promise.all([
    inquiryId ? Inquiry.findByPk(inquiryId, { attributes: ['id', 'number', 'contactId'], transaction }) : null,
    bookingId ? Booking.findByPk(bookingId, { attributes: ['id', 'number', 'contactId'], transaction }) : null,
  ]);
  if (inquiryId && !inquiry) throw new ApiError(httpStatus.BAD_REQUEST, 'The linked inquiry does not exist');
  if (bookingId && !booking) throw new ApiError(httpStatus.BAD_REQUEST, 'The linked demo does not exist');
  return { inquiry, booking };
};

/** Status timestamps for moving into `status`. */
const stampFor = (status, order, at = new Date()) => {
  const out = {};
  if (status === 'confirmed' && !order.confirmedAt) out.confirmedAt = at;
  if (status === 'shipped' && !order.shippedAt) out.shippedAt = at;
  if (status === 'delivered') {
    if (!order.deliveredAt) out.deliveredAt = at;
    if (!order.shippedAt) out.shippedAt = at;
  }
  if (status === 'cancelled') out.cancelledAt = at;
  if (status !== 'cancelled' && order.cancelledAt) {
    out.cancelledAt = null;
    out.cancelReason = null;
  }
  if (['pending', 'confirmed', 'processing'].includes(status)) {
    if (order.deliveredAt) out.deliveredAt = null;
  }
  return out;
};

/* ----------------------------------------------------------------------------
 * Create / import
 * ------------------------------------------------------------------------- */

const insertOrder = async ({ body, contact, items, status, ownerId, inquiry, booking, ctx, transaction }) => {
  const { items: priced, totals } = priceItems(items, body);
  const amountPaid = round(body.amountPaid || 0);
  const order = await Order.create(
    {
      contactId: contact.id,
      status,
      source: body.source || 'manual',
      externalRef: body.externalRef || null,
      currency: (body.currency || config.orders.currency).toUpperCase(),
      ...totals,
      amountPaid,
      paymentStatus: body.paymentStatus === 'refunded' ? 'refunded' : paymentStatusFor(amountPaid, totals.total),
      paymentMethod: body.paymentMethod || null,
      shippingAddress: body.shippingAddress || null,
      customerNote: body.customerNote || null,
      notes: body.notes || null,
      ownerId,
      inquiryId: inquiry?.id ?? null,
      bookingId: booking?.id ?? null,
      placedAt: body.placedAt || new Date(),
      ...stampFor(status, {}),
      createdById: ctx.actor?.id ?? null,
    },
    { transaction }
  );
  await OrderItem.bulkCreate(
    priced.map((i, position) => ({
      orderId: order.id,
      position,
      productId: i.productId || null,
      brand: i.brand || null,
      name: i.name,
      sku: i.sku || null,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      discount: i.discount,
      lineTotal: i.lineTotal,
    })),
    { transaction }
  );
  if (inquiry) {
    await InquiryMessage.create(
      {
        inquiryId: inquiry.id,
        authorType: 'system',
        isInternal: true,
        body: `Order ${order.reference} was created from this inquiry`,
      },
      { transaction }
    );
  }
  return order;
};

/**
 * Staff records a sale. body: { contactId | contact, items[], status (pending|confirmed), ownerId, inquiryId, bookingId,
 * discountTotal, shippingFee, taxTotal, amountPaid, paymentMethod, shippingAddress, notes, notifyCustomer }
 */
const createOrder = async (rawBody, ctx = {}) => {
  const {
    contactId,
    contact: contactInput,
    items,
    ownerId: rawOwner,
    notifyCustomer = false,
    status = 'pending',
    dealId,
    ...body
  } = normalize(rawBody);
  if (!items?.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Add at least one item');
  const linked = await productService.linkOrderItems(items);
  const ownerId = await resolveOwner(rawOwner === undefined ? (ctx.actor?.id ?? null) : rawOwner);
  // "Create order" on a deal: the deal must be one this person can see; its customer is the default
  const deal = dealId ? await dealService.getDealById(dealId, ctx.actor) : null;
  const created = await sequelize.transaction(async (transaction) => {
    const { inquiry, booking } = await resolveLinks(body, transaction);
    const inherited = !contactId && !contactInput ? deal?.contactId || inquiry?.contactId || booking?.contactId : null;
    const contact = await contactService.resolveContact({ contactId: contactId || inherited, contact: contactInput }, ctx, {
      source: body.source === 'website' ? 'website' : 'manual',
      transaction,
    });
    return insertOrder({ body, contact, items: linked, status, ownerId, inquiry, booking, ctx, transaction });
  });
  const full = await getOrderOrFail(created.id);
  await activityService.log(ctx, {
    action: activityActions.ORDER_CREATED,
    description: `recorded order ${full.reference}`,
    entity: orderEntity(full),
    metadata: {
      status: full.status,
      total: Number(full.total),
      currency: full.currency,
      items: full.items.length,
      from: full.inquiry ? `INQ-${full.inquiry.number}` : full.booking ? full.booking.reference : undefined,
    },
  });
  await notifyOwner(full, ctx, null);
  if (deal) await dealService.markWonByOrder(deal.id, full, ctx);
  const emailed = notifyCustomer && full.status === 'confirmed' ? await emailCustomer(full, 'orderConfirmed') : false;
  return { ...present(full), emailed, ...(deal && { dealId: deal.id }) };
};

/**
 * Website purchase (King Hydrogen store etc.). Idempotent on (source, externalRef): sending the
 * same order twice returns the first one. The customer is matched by email or created.
 */
const importOrder = async (rawBody, ctx = {}) => {
  const { customer, items, status = 'pending', ...body } = normalize(rawBody);
  const source = body.source || 'website';
  const existing = await Order.findOne({ where: { source, externalRef: body.externalRef }, attributes: ['id'] });
  if (existing) return { order: await getOrderById(existing.id), created: false };

  // website lines carry SKUs: link them to catalog products when the SKU matches
  const linked = await productService.linkOrderItems(items);
  let created;
  try {
    created = await sequelize.transaction(async (transaction) => {
      const contact = await contactService.resolveContact({ contact: customer }, ctx, { source: 'website', transaction });
      return insertOrder({ body: { ...body, source }, contact, items: linked, status, ownerId: null, ctx, transaction });
    });
  } catch (err) {
    // two deliveries of the same order at once: the unique index lets one win
    if (err.name === 'SequelizeUniqueConstraintError') {
      const winner = await Order.findOne({ where: { source, externalRef: body.externalRef }, attributes: ['id'] });
      if (winner) return { order: await getOrderById(winner.id), created: false };
    }
    throw err;
  }
  const full = await getOrderOrFail(created.id);
  await activityService.log(ctx, {
    action: activityActions.ORDER_IMPORTED,
    actorLabel: 'Website',
    description: `received order ${full.reference} from the website (${full.externalRef})`,
    entity: orderEntity(full),
    metadata: { total: Number(full.total), currency: full.currency, externalRef: full.externalRef },
  });
  // the purchase closes the customer's open deal for that brand, or is recorded as a won deal
  await dealService.recordWebsiteSale(full);
  await notificationService.notify({
    to: { permission: 'orders:update' },
    type: 'order.new',
    title: `Website order ${full.reference} · ${notificationService.money(full.total, full.currency)}`,
    body: [personName(full.contact), itemsSummary(full.items)].filter(Boolean).join(' · '),
    link: `/orders/${full.id}`,
    entity: { type: 'order', id: full.id },
    actorName: 'Website',
  });
  return { order: present(full), created: true };
};

/* ----------------------------------------------------------------------------
 * Update
 * ------------------------------------------------------------------------- */

/**
 * Replace the item list. Items keep their id when sent back with it (shipments refer to them);
 * an item that has shipped can't be removed or reduced below what was shipped.
 */
const replaceItems = async (order, items, totalsInput, transaction) => {
  const current = new Map(order.items.map((i) => [i.id, i]));
  const f = fulfilment(order.items, order.shipments);
  const allocated = (id) => (current.get(id)?.quantity ?? 0) - (f.remaining.get(id) ?? 0);
  const kept = new Set();
  items.forEach((i) => {
    if (i.id) {
      if (!current.has(i.id)) throw new ApiError(httpStatus.BAD_REQUEST, 'An item does not belong to this order');
      if (i.quantity < allocated(i.id))
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `${current.get(i.id).name}: ${allocated(i.id)} already shipped, so the quantity can't be lower`
        );
      kept.add(i.id);
    }
  });
  order.items.forEach((i) => {
    if (!kept.has(i.id) && allocated(i.id) > 0)
      throw new ApiError(httpStatus.BAD_REQUEST, `${i.name} has shipped and can't be removed`);
  });

  const { items: priced, totals } = priceItems(items, totalsInput);
  await OrderItem.destroy({ where: { orderId: order.id, id: { [Op.notIn]: [...kept] } }, transaction });
  for (const [position, i] of priced.entries()) {
    const fields = {
      position,
      brand: i.brand || null,
      name: i.name,
      sku: i.sku || null,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      discount: i.discount,
      lineTotal: i.lineTotal,
      productId: i.productId || null,
    };
    if (i.id) await OrderItem.update(fields, { where: { id: i.id }, transaction });
    else await OrderItem.create({ orderId: order.id, ...fields }, { transaction });
  }
  return totals;
};

const itemsSummary = (items) => items.map((i) => `${i.name} × ${i.quantity}`).join(', ');

const updateOrder = async (id, rawBody, ctx = {}) => {
  const { items: rawItems, contactId, ownerId, ...body } = normalize(rawBody);
  const items = rawItems ? await productService.linkOrderItems(rawItems) : rawItems;
  const order = await getOrderOrFail(id);
  const previousOwnerId = order.ownerId;
  const before = { items: itemsSummary(order.items), total: Number(order.total) };
  let changes = {};
  await sequelize.transaction(async (transaction) => {
    if (contactId && contactId !== order.contactId) {
      if (!(await Contact.findByPk(contactId, { attributes: ['id'], transaction })))
        throw new ApiError(httpStatus.BAD_REQUEST, 'Selected contact does not exist');
      changes.contactId = [order.contactId, contactId];
      order.contactId = contactId;
    }
    if (ownerId !== undefined && ownerId !== order.ownerId) {
      await resolveOwner(ownerId);
      changes.ownerId = [order.ownerId, ownerId];
      order.ownerId = ownerId;
    }
    if (body.currency) body.currency = body.currency.toUpperCase();
    changes = { ...changes, ...applyChanges(order, body, DETAIL_FIELDS) };
    if (
      body.shippingAddress !== undefined &&
      JSON.stringify(body.shippingAddress ?? null) !== JSON.stringify(order.shippingAddress ?? null)
    ) {
      changes.shippingAddress = ['previous address', 'new address'];
      order.shippingAddress = body.shippingAddress;
    }

    const moneyInput = {
      discountTotal: body.discountTotal ?? order.discountTotal,
      shippingFee: body.shippingFee ?? order.shippingFee,
      taxTotal: body.taxTotal ?? order.taxTotal,
    };
    const totals = items
      ? await replaceItems(order, items, moneyInput, transaction)
      : priceItems(
          order.items.map((i) => i.get()),
          moneyInput
        ).totals;
    Object.entries(totals).forEach(([k, v]) => order.set(k, v));
    if (order.paymentStatus !== 'refunded') order.paymentStatus = paymentStatusFor(order.amountPaid, totals.total);
    await order.save({ transaction });
  });

  const full = await getOrderOrFail(id);
  const after = { items: itemsSummary(full.items), total: Number(full.total) };
  if (after.items !== before.items) changes.items = [before.items, after.items];
  if (after.total !== before.total) changes.total = [before.total, after.total];
  if (Object.keys(changes).length) {
    await activityService.log(ctx, {
      action: activityActions.ORDER_UPDATED,
      description: `updated order ${full.reference}`,
      entity: orderEntity(full),
      metadata: { changes },
    });
  }
  if (full.ownerId !== previousOwnerId) await notifyOwner(full, ctx, previousOwnerId);
  return present(full);
};

/** Manual status change; transitions follow ORDER_TRANSITIONS. Confirm / cancel can email the customer. */
const setOrderStatus = async (id, { status, reason, notifyCustomer = false }, ctx = {}) => {
  const order = await getOrderOrFail(id);
  const from = order.status;
  if (from === status) return { ...present(order), emailed: false };
  if (!(ORDER_TRANSITIONS[from] || []).includes(status)) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `A ${label(orderStatuses, from).toLowerCase()} order can't be marked ${label(orderStatuses, status).toLowerCase()}`
    );
  }
  if (
    status === 'cancelled' &&
    order.shipments.some((s) => !VOID_SHIPMENT_STATUSES.includes(s.status) && s.status !== 'pending')
  ) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Part of this order is already on its way. Mark it returned instead, or update the shipment first'
    );
  }
  await order.update({
    status,
    ...stampFor(status, order),
    ...(status === 'cancelled' && { cancelReason: reason || null }),
  });
  const full = await getOrderOrFail(id);
  await activityService.log(ctx, {
    action: activityActions.ORDER_STATUS_CHANGED,
    description: `marked order ${full.reference} ${label(orderStatuses, status).toLowerCase()}`,
    entity: orderEntity(full),
    metadata: { changes: { status: [from, status] }, ...(reason && { reason }) },
  });
  let emailed = false;
  if (notifyCustomer && status === 'confirmed') emailed = await emailCustomer(full, 'orderConfirmed');
  if (notifyCustomer && status === 'cancelled') emailed = await emailCustomer(full, 'orderCancelled', { reason });
  return { ...present(full), emailed };
};

/** Record what the customer has paid; the status follows unless it's a refund. */
const updatePayment = async (id, { amountPaid, paymentMethod, refunded = false }, ctx = {}) => {
  const order = await getOrderOrFail(id);
  const before = {
    amountPaid: Number(order.amountPaid),
    paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod,
  };
  const nextPaid = amountPaid === undefined ? Number(order.amountPaid) : round(amountPaid);
  await order.update({
    amountPaid: nextPaid,
    ...(paymentMethod !== undefined && { paymentMethod: paymentMethod || null }),
    paymentStatus: refunded ? 'refunded' : paymentStatusFor(nextPaid, order.total),
  });
  const full = await getOrderOrFail(id);
  const changes = {};
  ['amountPaid', 'paymentStatus', 'paymentMethod'].forEach((k) => {
    const v = k === 'amountPaid' ? Number(full[k]) : full[k];
    if (v !== before[k]) changes[k] = [before[k], v];
  });
  if (Object.keys(changes).length) {
    await activityService.log(ctx, {
      action: activityActions.ORDER_PAYMENT_UPDATED,
      description: `updated the payment on order ${full.reference}`,
      entity: orderEntity(full),
      metadata: { changes },
    });
  }
  return present(full);
};

const deleteOrder = async (id, ctx = {}) => {
  const order = await getOrderOrFail(id);
  const entity = orderEntity(order);
  await order.destroy();
  await activityService.log(ctx, {
    action: activityActions.ORDER_DELETED,
    description: `deleted order ${order.reference}`,
    entity,
  });
};

/* ----------------------------------------------------------------------------
 * Shipments
 * ------------------------------------------------------------------------- */

const trackingUrlFor = (carrier, trackingNumber) => {
  const template = shipmentCarriers.find((c) => c.value === carrier)?.trackingUrl;
  return template && trackingNumber ? template.replace('{n}', encodeURIComponent(trackingNumber)) : null;
};

/**
 * Move the order along from its shipments: everything delivered → delivered, everything on its
 * way → shipped, some of it → processing. Cancelled / returned orders are left alone.
 * Returns [from, to] when it changed.
 */
const syncOrderStatus = async (orderId, transaction) => {
  const order = await Order.findByPk(orderId, { include: [itemsInclude(), shipmentsInclude()], transaction });
  if (['cancelled', 'returned'].includes(order.status)) return null;
  const f = fulfilment(order.items, order.shipments);
  if (!f.totalUnits) return null;
  let next = order.status;
  if (f.deliveredUnits >= f.totalUnits) next = 'delivered';
  else if (f.shippedUnits >= f.totalUnits) next = 'shipped';
  else if (f.shippedUnits > 0) next = 'processing';
  else if (['shipped', 'delivered'].includes(order.status)) next = 'processing';
  if (next === order.status) return null;
  const at =
    next === 'delivered'
      ? new Date(
          Math.max(...order.shipments.filter((s) => s.deliveredAt).map((s) => new Date(s.deliveredAt).getTime()), 0) ||
            Date.now()
        )
      : new Date();
  const from = order.status;
  await order.update({ status: next, ...stampFor(next, order, at) }, { transaction });
  return [from, next];
};

const logAutoStatus = async (ctx, order, change, why) => {
  if (!change) return;
  await activityService.log(ctx, {
    action: activityActions.ORDER_STATUS_CHANGED,
    description: `marked order ${order.reference} ${label(orderStatuses, change[1]).toLowerCase()} (${why})`,
    entity: orderEntity(order),
    metadata: { changes: { status: change }, automatic: true },
  });
};

/**
 * The tracking email goes out once per shipment, as soon as the customer can follow it: it has a
 * tracking number, or it is on its way (not for a delivered / failed / returned shipment).
 */
const canTrack = (shipment) =>
  !['delivered', 'failed', 'returned'].includes(shipment.status) &&
  (!!shipment.trackingNumber || ACTIVE_SHIPMENT_STATUSES.includes(shipment.status));

/** Email the customer this shipment's tracking (once). Returns whether it was sent. */
const sendTracking = async (order, shipment) => {
  if (shipment.customerNotifiedAt || !canTrack(shipment)) return false;
  const units = (list) => list.reduce((n, i) => n + i.quantity, 0);
  const sent = await emailCustomer(order, 'orderShipped', {
    shipment: shipment.get(),
    partial: units(shipment.items) < units(order.items),
    preparing: shipment.status === 'pending',
  });
  if (sent) await shipment.update({ customerNotifiedAt: new Date() });
  return sent;
};

const getShipmentOrFail = (order, shipmentId) => {
  const shipment = order.shipments.find((s) => s.id === shipmentId);
  if (!shipment) throw new ApiError(httpStatus.NOT_FOUND, 'Shipment not found');
  return shipment;
};

const shipmentStamps = (status, shipment = {}, body = {}) => ({
  ...(status !== 'pending' && !shipment.shippedAt && { shippedAt: body.shippedAt || new Date() }),
  ...(status === 'delivered' && { deliveredAt: body.deliveredAt || shipment.deliveredAt || new Date() }),
  ...(status !== 'delivered' && shipment.deliveredAt && { deliveredAt: null }),
});

/**
 * Add a shipment. items: [{ orderItemId, quantity }] — defaults to everything not shipped yet.
 * notifyCustomer (default on) emails the customer the tracking details: see sendTracking.
 */
const addShipment = async (orderId, rawBody, ctx = {}) => {
  const { items: requested, notifyCustomer = true, ...body } = normalize(rawBody);
  const order = await getOrderOrFail(orderId);
  if (['cancelled', 'returned'].includes(order.status))
    throw new ApiError(httpStatus.BAD_REQUEST, `This order is ${order.status}`);
  const f = fulfilment(order.items, order.shipments);
  const items = (requested || order.items.map((i) => ({ orderItemId: i.id, quantity: f.remaining.get(i.id) }))).filter(
    (i) => i.quantity > 0
  );
  if (!items.length)
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      requested ? 'Choose at least one item to ship' : 'Everything on this order has already been shipped'
    );
  items.forEach((i) => {
    if (!f.remaining.has(i.orderItemId)) throw new ApiError(httpStatus.BAD_REQUEST, 'An item does not belong to this order');
    if (i.quantity > f.remaining.get(i.orderItemId)) {
      const item = order.items.find((x) => x.id === i.orderItemId);
      throw new ApiError(httpStatus.BAD_REQUEST, `Only ${f.remaining.get(i.orderItemId)} of ${item.name} left to ship`);
    }
  });

  const status = body.status || 'in_transit';
  let shipment;
  let change;
  await sequelize.transaction(async (transaction) => {
    shipment = await Shipment.create(
      {
        orderId,
        carrier: body.carrier,
        carrierName: body.carrier === 'other' ? body.carrierName || null : null,
        trackingNumber: body.trackingNumber || null,
        trackingUrl: body.trackingUrl || trackingUrlFor(body.carrier, body.trackingNumber),
        status,
        items,
        estimatedDelivery: body.estimatedDelivery || null,
        notes: body.notes || null,
        createdById: ctx.actor?.id ?? null,
        ...shipmentStamps(status, {}, body),
      },
      { transaction }
    );
    change = await syncOrderStatus(orderId, transaction);
  });

  const full = await getOrderOrFail(orderId);
  await activityService.log(ctx, {
    action: activityActions.SHIPMENT_CREATED,
    description: `added a ${label(shipmentCarriers, shipment.carrier)} shipment to order ${full.reference}${shipment.trackingNumber ? ` (${shipment.trackingNumber})` : ''}`,
    entity: orderEntity(full),
    metadata: {
      carrier: shipment.carrier,
      trackingNumber: shipment.trackingNumber,
      status,
      units: items.reduce((n, i) => n + i.quantity, 0),
    },
  });
  await logAutoStatus(ctx, full, change, 'from its shipments');
  const emailed = notifyCustomer
    ? await sendTracking(
        full,
        full.shipments.find((s) => s.id === shipment.id)
      )
    : false;
  return { ...present(full), emailed, shipmentId: shipment.id };
};

const SHIPMENT_FIELDS = ['carrier', 'carrierName', 'trackingNumber', 'trackingUrl', 'estimatedDelivery', 'notes'];

/** Update tracking or move a shipment along (in transit → out for delivery → delivered …). */
const updateShipment = async (orderId, shipmentId, rawBody, ctx = {}) => {
  const { status, notifyCustomer = true, deliveredAt, shippedAt, ...body } = normalize(rawBody);
  const order = await getOrderOrFail(orderId);
  const shipment = getShipmentOrFail(order, shipmentId);
  const fromStatus = shipment.status;
  if (status && VOID_SHIPMENT_STATUSES.includes(fromStatus) && !VOID_SHIPMENT_STATUSES.includes(status)) {
    // reviving a failed/returned shipment needs its units to still be free
    const f = fulfilment(order.items, order.shipments);
    const short = shipment.items.find((i) => i.quantity > (f.remaining.get(i.orderItemId) ?? 0));
    if (short) throw new ApiError(httpStatus.BAD_REQUEST, 'Those items have been sent again in another shipment');
  }
  let change;
  let changes;
  await sequelize.transaction(async (transaction) => {
    changes = applyChanges(shipment, body, SHIPMENT_FIELDS);
    if ((changes.trackingNumber || changes.carrier) && body.trackingUrl === undefined) {
      const auto = trackingUrlFor(shipment.carrier, shipment.trackingNumber);
      if (auto) shipment.trackingUrl = auto;
    }
    if (status && status !== fromStatus) {
      changes.status = [fromStatus, status];
      shipment.status = status;
      Object.assign(shipment, shipmentStamps(status, shipment, { deliveredAt, shippedAt }));
    } else if (deliveredAt && shipment.status === 'delivered') shipment.deliveredAt = deliveredAt;
    await shipment.save({ transaction });
    change = await syncOrderStatus(orderId, transaction);
  });
  const full = await getOrderOrFail(orderId);
  if (Object.keys(changes).length) {
    await activityService.log(ctx, {
      action: activityActions.SHIPMENT_UPDATED,
      description: changes.status
        ? `marked the ${label(shipmentCarriers, shipment.carrier)} shipment on ${full.reference} ${label(shipmentStatuses, status).toLowerCase()}`
        : `updated the ${label(shipmentCarriers, shipment.carrier)} shipment on ${full.reference}`,
      entity: orderEntity(full),
      metadata: { changes },
    });
  }
  await logAutoStatus(ctx, full, change, 'from its shipments');
  // tracking added later, or the parcel just left: the customer hears about it once
  const emailed = notifyCustomer
    ? await sendTracking(
        full,
        full.shipments.find((s) => s.id === shipment.id)
      )
    : false;
  return { ...present(full), emailed };
};

const deleteShipment = async (orderId, shipmentId, ctx = {}) => {
  const order = await getOrderOrFail(orderId);
  const shipment = getShipmentOrFail(order, shipmentId);
  let change;
  await sequelize.transaction(async (transaction) => {
    await shipment.destroy({ transaction });
    change = await syncOrderStatus(orderId, transaction);
  });
  const full = await getOrderOrFail(orderId);
  await activityService.log(ctx, {
    action: activityActions.SHIPMENT_DELETED,
    description: `removed the ${label(shipmentCarriers, shipment.carrier)} shipment from order ${full.reference}`,
    entity: orderEntity(full),
    metadata: { trackingNumber: shipment.trackingNumber },
  });
  await logAutoStatus(ctx, full, change, 'a shipment was removed');
  return present(full);
};

/** 8 aggregate queries including revenue; cached per actor ("mine" is actor-specific). */
const getOrderStats = cache.cached((actor) => `order:stats:${actor?.id || 'anon'}`, { tags: ['orders'] }, computeOrderStats);

module.exports = {
  fulfilment,
  priceItems,
  paymentStatusFor,
  getOrderById,
  queryOrders,
  getOrderStats,
  // every write below drops the 'orders' tag once it succeeds
  ...cache.invalidating(['orders'], {
    createOrder,
    importOrder,
    updateOrder,
    setOrderStatus,
    updatePayment,
    deleteOrder,
    addShipment,
    updateShipment,
    deleteShipment,
  }),
};

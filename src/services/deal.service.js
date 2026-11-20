const { Op, fn, col, literal, where: sqlWhere } = require('sequelize');
const { status: httpStatus } = require('http-status');
const {
  Deal,
  DealItem,
  DealContact,
  Contact,
  BookingMember,
  User,
  Role,
  Inquiry,
  InquiryInbox,
  Booking,
  Order,
  Lead,
  Product,
  sequelize,
} = require('../models');
const ApiError = require('../utils/ApiError');
const config = require('../config/config');
const logger = require('../config/logger');
const { normalize, applyChanges, parseReference, personName } = require('../utils/records');
const { hasPermission } = require('../config/permissions');
const { activityActions, entityTypes } = require('../config/activity');
const { OPEN_DEAL_STAGES, dealStages, brands } = require('../config/enums');
const activityService = require('./activity.service');
const emailService = require('./email.service');
const notificationService = require('./notification.service');
const contactService = require('./contact.service');
const { assertAssignable, userSummaryAttributes } = require('./staff.service');

/**
 * Sales pipeline. Same stages for every brand:
 *   new → qualified → demo_scheduled → proposal_sent → negotiation → won | lost
 *
 * Who sees what: people with sales:assign (managers) see every deal; everyone else only the
 * deals they own. Deals open themselves from the website (inquiry in a "creates deals" inbox,
 * demo request) and website purchases arrive as won deals.
 */

/** Who can own a deal. */
const OWNER_PERMISSION = 'sales:update';
/** Sees every deal (not only their own) and can reassign. */
const SEE_ALL_PERMISSION = 'sales:assign';

const WEBSITE_CTX = { actorLabel: 'Website' };
const DETAIL_FIELDS = ['title', 'brand', 'currency', 'expectedCloseDate', 'source', 'nextStep', 'nextStepAt', 'notes'];

const round = (n) => Math.round((Number(n) || 0) * 100) / 100;
const label = (list, v) => list.find((o) => o.value === v)?.label || v;
const stageLabel = (v) => label(dealStages, v);
const brandLabel = (v) => (v ? label(brands, v) : null);
const stageIndex = (v) => OPEN_DEAL_STAGES.indexOf(v);
const isOpenStage = (v) => OPEN_DEAL_STAGES.includes(v);

const canSeeAll = (actor) => !actor || hasPermission(actor.permissions, SEE_ALL_PERMISSION);
const scopeWhere = (actor) => (canSeeAll(actor) ? {} : { ownerId: actor.id });
const dealEntity = (d) => ({ type: entityTypes.DEAL, id: d.id, label: `${d.reference} · ${d.title}` });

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
const itemsInclude = () => ({ model: DealItem, as: 'items', separate: true, order: [['position', 'ASC']] });
/** Every customer on the deal → `contacts` in the JSON (main contact first). */
const peopleInclude = () => ({ model: DealContact, as: 'people', separate: true, order: [['position', 'ASC']], include: [contactInclude()] });
const detailIncludes = () => [
  contactInclude(),
  peopleInclude(),
  ownerInclude(),
  { model: User, as: 'createdBy', attributes: userSummaryAttributes },
  {
    model: Inquiry,
    as: 'inquiry',
    attributes: ['id', 'number', 'subject', 'status'],
    include: [{ model: InquiryInbox, as: 'inbox', attributes: ['id', 'key', 'name'] }],
  },
  { model: Booking, as: 'booking', attributes: ['id', 'number', 'status', 'scheduledAt'] },
  { model: Order, as: 'order', attributes: ['id', 'number', 'status', 'total', 'currency'] },
  { model: Lead, as: 'lead', attributes: ['id', 'number', 'status'] },
  itemsInclude(),
];

/* ----------------------------------------------------------------------------
 * Queries
 * ------------------------------------------------------------------------- */

/** EXISTS over the deal's customers (dc = deal_contacts, c = contacts, o = organizations); :named values escaped. */
const hasCustomer = (condition, replacements) =>
  literal(
    `EXISTS (SELECT 1 FROM deal_contacts dc JOIN contacts c ON c.id = dc.contact_id LEFT JOIN organizations o ON o.id = c.organization_id WHERE dc.deal_id = "Deal"."id" AND ${condition.replace(/:(\w+)/g, (_, k) => sequelize.escape(replacements[k]))})`
  );

const loadDeal = (id, transaction) => Deal.findByPk(id, { include: detailIncludes(), transaction });

/** The deal, if `actor` may see it (owners see their own; sales:assign sees all). */
const getDealOrFail = async (id, actor) => {
  const deal = await loadDeal(id);
  if (!deal || (!canSeeAll(actor) && deal.ownerId !== actor.id)) throw new ApiError(httpStatus.NOT_FOUND, 'Deal not found');
  return deal;
};

const getDealById = async (id, actor) => (await getDealOrFail(id, actor)).toJSON();

/**
 * @param {Object} filter - { search, status ('open' | 'won' | 'lost' | 'closed'), stage, brand, ownerId (uuid | 'unassigned'),
 *   source, contactId, inquiryId, bookingId, orderId, leadId, overdue }
 */
const queryDeals = async (filter = {}, options = {}, actor = null) => {
  const where = { ...scopeWhere(actor) };
  if (filter.status === 'open') where.stage = { [Op.in]: OPEN_DEAL_STAGES };
  else if (filter.status === 'closed') where.stage = { [Op.in]: ['won', 'lost'] };
  else if (filter.status) where.stage = filter.status;
  if (filter.stage) where.stage = filter.stage;
  if (filter.brand === 'none') where.brand = null;
  else if (filter.brand) where.brand = filter.brand;
  if (filter.ownerId === 'unassigned') {
    if (canSeeAll(actor)) where.ownerId = null;
  } else if (filter.ownerId && canSeeAll(actor)) where.ownerId = filter.ownerId;
  ['source', 'inquiryId', 'bookingId', 'orderId', 'leadId'].forEach((k) => {
    if (filter[k]) where[k] = filter[k];
  });
  const and = [];
  // any customer on the deal, not only the main contact
  if (filter.contactId) and.push(hasCustomer('dc.contact_id = :id', { id: filter.contactId }));
  if (filter.overdue) {
    where.nextStepAt = { [Op.lt]: new Date() };
    if (!filter.status && !filter.stage) where.stage = { [Op.in]: OPEN_DEAL_STAGES };
  }
  if (filter.search) {
    const term = `%${filter.search}%`;
    const number = parseReference(filter.search, 'DEAL');
    where[Op.or] = [
      { title: { [Op.iLike]: term } },
      sqlWhere(fn('concat_ws', ' ', col('contact.first_name'), col('contact.last_name')), { [Op.iLike]: term }),
      sqlWhere(col('contact.email'), { [Op.iLike]: term }),
      sqlWhere(col('contact->organization.name'), { [Op.iLike]: term }),
      hasCustomer(
        `(concat_ws(' ', c.first_name, c.last_name) ILIKE :t OR c.email ILIKE :t OR c.phone ILIKE :t OR o.name ILIKE :t)`,
        { t: term }
      ),
      ...(number ? [{ number }] : []),
    ];
  }
  if (and.length) where[Op.and] = and;
  const page = await Deal.paginate(where, {
    sortBy: 'updatedAt:desc',
    ...options,
    include: [contactInclude(), ownerInclude(), itemsInclude(), peopleInclude()],
  });
  return { ...page, results: page.results.map((d) => d.toJSON()) };
};

/** Pipeline numbers for what `actor` can see. */
const getDealStats = async (actor) => {
  const scope = scopeWhere(actor);
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const since = new Date(now.getTime() - 90 * 864e5);
  const sum = (attr) => [fn('COALESCE', fn('SUM', col(attr)), 0), attr];
  const [byStage, wonMonth, closed, overdue, unassigned, mine] = await Promise.all([
    Deal.findAll({
      attributes: ['stage', [fn('COUNT', col('id')), 'count'], sum('value')],
      where: { ...scope, stage: { [Op.in]: OPEN_DEAL_STAGES } },
      group: ['stage'],
      raw: true,
    }),
    Deal.findAll({
      attributes: ['wonOnline', [fn('COUNT', col('id')), 'count'], sum('value')],
      where: { ...scope, stage: 'won', closedAt: { [Op.gte]: monthStart } },
      group: ['wonOnline'],
      raw: true,
    }),
    Deal.findAll({
      attributes: ['stage', [fn('COUNT', col('id')), 'count']],
      // website purchases close themselves: the win rate is about deals the team worked
      where: { ...scope, stage: { [Op.in]: ['won', 'lost'] }, wonOnline: false, closedAt: { [Op.gte]: since } },
      group: ['stage'],
      raw: true,
    }),
    Deal.count({ where: { ...scope, stage: { [Op.in]: OPEN_DEAL_STAGES }, nextStepAt: { [Op.lt]: now } } }),
    canSeeAll(actor) ? Deal.count({ where: { stage: { [Op.in]: OPEN_DEAL_STAGES }, ownerId: null } }) : 0,
    actor ? Deal.count({ where: { ownerId: actor.id, stage: { [Op.in]: OPEN_DEAL_STAGES } } }) : 0,
  ]);
  const stages = Object.fromEntries(OPEN_DEAL_STAGES.map((s) => [s, { count: 0, value: 0, weighted: 0 }]));
  byStage.forEach((r) => {
    const probability = dealStages.find((s) => s.value === r.stage)?.probability ?? 0;
    stages[r.stage] = { count: Number(r.count), value: round(r.value), weighted: round((Number(r.value) * probability) / 100) };
  });
  const totals = Object.values(stages).reduce(
    (a, s) => ({ count: a.count + s.count, value: round(a.value + s.value), weighted: round(a.weighted + s.weighted) }),
    { count: 0, value: 0, weighted: 0 }
  );
  const won = (online) => {
    const r = wonMonth.find((x) => x.wonOnline === online);
    return { count: Number(r?.count || 0), value: round(r?.value || 0) };
  };
  const closedCount = (stage) => Number(closed.find((r) => r.stage === stage)?.count || 0);
  const decided = closedCount('won') + closedCount('lost');
  return {
    open: totals,
    byStage: stages,
    wonMonth: {
      count: won(true).count + won(false).count,
      value: round(won(true).value + won(false).value),
      website: won(true),
      team: won(false),
    },
    winRate: decided ? Math.round((closedCount('won') / decided) * 100) : null,
    overdue,
    unassigned,
    mine,
    currency: config.orders.currency,
  };
};

/* ----------------------------------------------------------------------------
 * Owners
 * ------------------------------------------------------------------------- */

/**
 * Next sales rep in turn: active people who can work deals but don't see the whole pipeline
 * (managers hand work out, they don't get it automatically). The one whose last automatic or
 * manual assignment is oldest goes next. null when there are no reps.
 */
const pickSalesRep = async (transaction) => {
  const users = await User.findAll({
    where: { isActive: true },
    attributes: ['id'],
    include: [{ model: Role, as: 'role', attributes: ['permissions'] }],
    order: [['id', 'ASC']],
    transaction,
  });
  const reps = users
    .filter((u) => hasPermission(u.role?.permissions, OWNER_PERMISSION) && !hasPermission(u.role?.permissions, SEE_ALL_PERMISSION))
    .map((u) => u.id);
  if (!reps.length) return null;
  const last = await Deal.findAll({
    attributes: ['ownerId', [fn('MAX', col('assigned_at')), 'last']],
    where: { ownerId: { [Op.in]: reps } },
    group: ['ownerId'],
    raw: true,
    transaction,
  });
  const at = new Map(last.map((r) => [r.ownerId, r.last ? new Date(r.last).getTime() : 0]));
  return [...reps].sort((a, b) => (at.get(a) || 0) - (at.get(b) || 0) || a.localeCompare(b))[0];
};

/** `candidate` when they can work deals (e.g. the person handling the inquiry), otherwise the next rep. */
const ownerFor = async (candidateId, transaction) => {
  if (candidateId) {
    const user = await User.findByPk(candidateId, {
      attributes: ['id', 'isActive'],
      include: [{ model: Role, as: 'role', attributes: ['permissions'] }],
      transaction,
    });
    if (user?.isActive && hasPermission(user.role?.permissions, OWNER_PERMISSION)) return user.id;
  }
  return pickSalesRep(transaction);
};

/** Who owns a new deal created by `actor`. Reps always own what they create; giving it to someone else needs sales:assign. */
const resolveNewOwner = async (ownerId, actor) => {
  if (!actor) return ownerId ?? null;
  if (!canSeeAll(actor)) {
    if (ownerId && ownerId !== actor.id) throw new ApiError(httpStatus.FORBIDDEN, "You don't have permission to assign deals");
    return actor.id;
  }
  if (ownerId === undefined) return hasPermission(actor.permissions, OWNER_PERMISSION) ? actor.id : null;
  if (ownerId) await assertAssignable(ownerId, OWNER_PERMISSION, 'the sales pipeline');
  return ownerId;
};

const notifyOwner = (deal, ctx, previousOwnerId) => {
  if (!deal.owner || deal.ownerId === previousOwnerId || deal.ownerId === ctx.actor?.id) return null;
  return notificationService.assignedToYou(deal.owner.email, {
    kind: 'deal',
    record: deal.toJSON(),
    assignee: deal.owner,
    assignedBy: ctx.actor || null,
  });
};

/* ----------------------------------------------------------------------------
 * Items
 * ------------------------------------------------------------------------- */

/** Priced lines; catalog products must exist. */
const priceItems = async (items = [], transaction) => {
  const ids = [...new Set(items.map((i) => i.productId).filter(Boolean))];
  if (ids.length) {
    const found = await Product.count({ where: { id: { [Op.in]: ids } }, transaction });
    if (found !== ids.length) throw new ApiError(httpStatus.BAD_REQUEST, 'A selected product no longer exists');
  }
  return items.map((i, position) => {
    const quantity = Number(i.quantity) || 1;
    const unitPrice = round(i.unitPrice);
    return {
      position,
      productId: i.productId || null,
      name: i.name,
      sku: i.sku || null,
      quantity,
      unitPrice,
      lineTotal: round(quantity * unitPrice),
    };
  });
};

const valueOf = (priced) => round(priced.reduce((n, i) => n + i.lineTotal, 0));
const itemsSummary = (items) => (items || []).map((i) => `${i.name} × ${i.quantity}`).join(', ');

const replaceItems = async (dealId, priced, transaction) => {
  await DealItem.destroy({ where: { dealId }, transaction });
  if (priced.length) await DealItem.bulkCreate(priced.map((i) => ({ ...i, dealId })), { transaction });
};

/** A catalog line for a product named on a website form (exact name, case-insensitive), or none. */
const catalogLine = async (productName, brand, transaction) => {
  if (!productName) return [];
  const product = await Product.findOne({
    where: { name: { [Op.iLike]: productName.trim() }, status: { [Op.ne]: 'archived' } },
    include: brand ? [{ association: 'brand', where: { slug: brand }, attributes: [] }] : [],
    transaction,
  });
  if (!product) return [];
  return priceItems([{ productId: product.id, name: product.name, sku: product.sku, quantity: 1, unitPrice: product.price || 0 }], transaction);
};

/* ----------------------------------------------------------------------------
 * Create
 * ------------------------------------------------------------------------- */

/** Customer members of a demo booking, in order. */
const bookingCustomers = async (bookingId, transaction) =>
  (
    await BookingMember.findAll({
      where: { bookingId, contactId: { [Op.ne]: null } },
      attributes: ['contactId'],
      order: [['position', 'ASC']],
      transaction,
    })
  ).map((m) => m.contactId);

const defaultTitle = (contact, brand) => {
  const who = contact.organization?.name || personName(contact) || 'New customer';
  return brand ? `${who} · ${brandLabel(brand)}` : who;
};

/** The deal's customers, in order; the first is the main contact (deals.contact_id). */
const setCustomers = async (deal, contactIds, transaction) => {
  const ids = [...new Set(contactIds)];
  await DealContact.destroy({ where: { dealId: deal.id }, transaction });
  await DealContact.bulkCreate(
    ids.map((contactId, position) => ({ dealId: deal.id, contactId, position })),
    { transaction }
  );
  if (deal.contactId !== ids[0]) await deal.update({ contactId: ids[0] }, { transaction });
};

const customerNames = (deal) => (deal.people || []).map((p) => personName(p.contact)).join(', ');

/**
 * Insert a deal + its items (inside `transaction`). fields must include stage; contactIds lists
 * every customer (main contact first).
 */
const insertDeal = async ({ fields, contactIds, items = [], ownerId, ctx, transaction }) => {
  const now = new Date();
  const closed = !isOpenStage(fields.stage);
  const deal = await Deal.create(
    {
      currency: config.orders.currency,
      ...fields,
      contactId: contactIds[0],
      value: items.length ? valueOf(items) : round(fields.value || 0),
      ownerId: ownerId ?? null,
      assignedAt: ownerId ? now : null,
      stageChangedAt: now,
      closedAt: closed ? fields.closedAt || now : null,
      createdById: ctx.actor?.id ?? null,
    },
    { transaction }
  );
  await replaceItems(deal.id, items, transaction);
  await setCustomers(deal, contactIds, transaction);
  return deal;
};

/** Open deal for this brand that has this customer on it (the newest), so the website doesn't open duplicates. */
const findOpenDeal = (contactId, brand, transaction) =>
  Deal.findOne({
    where: {
      brand: brand || null,
      stage: { [Op.in]: OPEN_DEAL_STAGES },
      [Op.and]: [hasCustomer('dc.contact_id = :id', { id: contactId })],
    },
    order: [['updatedAt', 'DESC']],
    transaction,
  });

/**
 * Staff add a deal. body: { customers: [{ contactId } | { contact }] (or one contactId | contact), title, brand, stage (open stages), value | items[], currency,
 *   expectedCloseDate, source, ownerId, nextStep, nextStepAt, notes, inquiryId, bookingId }
 * From an inquiry or demo, the customer, brand and title come from it when not given.
 */
const createDeal = async (rawBody, ctx = {}) => {
  const { contactId, contact: contactInput, customers, items: rawItems, ownerId: rawOwner, ...body } = normalize(rawBody);
  const ownerId = await resolveNewOwner(rawOwner, ctx.actor);
  const created = await sequelize.transaction(async (transaction) => {
    const [inquiry, booking] = await Promise.all([
      body.inquiryId ? Inquiry.findByPk(body.inquiryId, { attributes: ['id', 'number', 'subject', 'contactId', 'brand', 'productName'], transaction }) : null,
      body.bookingId ? Booking.findByPk(body.bookingId, { attributes: ['id', 'number', 'contactId', 'brand', 'productName'], transaction }) : null,
    ]);
    if (body.inquiryId && !inquiry) throw new ApiError(httpStatus.BAD_REQUEST, 'The linked inquiry does not exist');
    if (body.bookingId && !booking) throw new ApiError(httpStatus.BAD_REQUEST, 'The linked demo does not exist');
    if (inquiry) {
      const taken = await Deal.findOne({ where: { inquiryId: inquiry.id }, attributes: ['id', 'number'], transaction });
      if (taken) throw new ApiError(httpStatus.CONFLICT, `This inquiry is already on deal ${taken.reference}`);
    }
    // from an inquiry / demo the customers come with it unless they were picked
    let picked = customers?.length ? customers : contactId || contactInput ? [{ contactId, contact: contactInput }] : [];
    if (!picked.length && inquiry) picked = [{ contactId: inquiry.contactId }];
    if (!picked.length && booking) picked = (await bookingCustomers(booking.id, transaction)).map((id) => ({ contactId: id }));
    const people = await contactService.resolveContacts(picked, ctx, { source: 'manual', transaction });
    const contact = await Contact.findByPk(people[0].id, { include: [contactService.organizationInclude], transaction });
    const brand = body.brand !== undefined ? body.brand : inquiry?.brand || booking?.brand || null;
    const items = rawItems
      ? await priceItems(rawItems, transaction)
      : await catalogLine(inquiry?.productName || booking?.productName, brand, transaction);
    let stage = body.stage || (inquiry ? 'qualified' : 'new');
    if (booking && stageIndex(stage) < stageIndex('demo_scheduled')) stage = 'demo_scheduled';
    return insertDeal({
      fields: {
        ...body,
        title: body.title || inquiry?.subject || defaultTitle(contact, brand),
        brand,
        stage,
        source: body.source || (inquiry || booking ? 'website' : 'manual'),
      },
      contactIds: people.map((c) => c.id),
      items,
      ownerId,
      ctx,
      transaction,
    });
  });
  const full = await loadDeal(created.id);
  await activityService.log(ctx, {
    action: activityActions.DEAL_CREATED,
    description: `added deal ${full.reference}`,
    entity: dealEntity(full),
    metadata: {
      stage: full.stage,
      value: Number(full.value),
      owner: personName(full.owner),
      customers: customerNames(full),
      from: full.inquiry?.reference || full.booking?.reference,
    },
  });
  await notifyOwner(full, ctx, null);
  return full.toJSON();
};

/* ----------------------------------------------------------------------------
 * Update / stage / delete
 * ------------------------------------------------------------------------- */

const updateDeal = async (id, rawBody, ctx = {}) => {
  const { items: rawItems, ownerId, customers, bookingId, value, ...body } = normalize(rawBody);
  const deal = await getDealOrFail(id, ctx.actor);
  const previousOwnerId = deal.ownerId;
  const before = { items: itemsSummary(deal.items), value: Number(deal.value) };
  let changes = {};
  let advanced = null;
  await sequelize.transaction(async (transaction) => {
    if (customers) {
      const people = await contactService.resolveContacts(customers, ctx, { source: 'manual', transaction });
      const ids = people.map((c) => c.id);
      const current = (deal.people || []).map((p) => p.contactId);
      if (ids.join() !== current.join()) {
        changes.customers = [customerNames(deal), people.map((c) => personName(c)).join(', ')];
        await setCustomers(deal, ids, transaction);
      }
    }
    if (ownerId !== undefined && ownerId !== deal.ownerId) {
      if (!canSeeAll(ctx.actor)) throw new ApiError(httpStatus.FORBIDDEN, "You don't have permission to assign deals");
      if (ownerId) await assertAssignable(ownerId, OWNER_PERMISSION, 'the sales pipeline');
      changes.owner = [personName(deal.owner), ownerId ? personName(await User.findByPk(ownerId, { transaction })) : null];
      deal.ownerId = ownerId;
      deal.assignedAt = ownerId ? new Date() : null;
    }
    if (bookingId !== undefined && bookingId !== deal.bookingId) {
      if (bookingId && !(await Booking.findByPk(bookingId, { attributes: ['id'], transaction })))
        throw new ApiError(httpStatus.BAD_REQUEST, 'The linked demo does not exist');
      changes.demo = [deal.bookingId ? 'linked' : null, bookingId ? 'linked' : null];
      deal.bookingId = bookingId;
      // booking a demo moves an early deal to "Demo scheduled"
      if (bookingId && deal.isOpen && stageIndex(deal.stage) < stageIndex('demo_scheduled')) {
        advanced = [deal.stage, 'demo_scheduled'];
        deal.stage = 'demo_scheduled';
        deal.stageChangedAt = new Date();
      }
    }
    changes = { ...changes, ...applyChanges(deal, body, DETAIL_FIELDS) };
    if (rawItems) {
      const priced = await priceItems(rawItems, transaction);
      await replaceItems(deal.id, priced, transaction);
      deal.value = priced.length ? valueOf(priced) : value !== undefined ? round(value) : deal.value;
    } else if (value !== undefined && !deal.items.length) {
      deal.value = round(value);
    }
    await deal.save({ transaction });
  });
  const full = await loadDeal(id);
  const after = { items: itemsSummary(full.items), value: Number(full.value) };
  if (after.items !== before.items) changes.items = [before.items || null, after.items || null];
  if (after.value !== before.value) changes.value = [before.value, after.value];
  if (advanced) changes.stage = advanced;
  if (Object.keys(changes).length) {
    const reassigned = full.ownerId !== previousOwnerId;
    await activityService.log(ctx, {
      action: reassigned && Object.keys(changes).length === 1 ? activityActions.DEAL_ASSIGNED : activityActions.DEAL_UPDATED,
      description:
        reassigned && Object.keys(changes).length === 1
          ? full.ownerId
            ? `assigned deal ${full.reference} to ${personName(full.owner)}`
            : `unassigned deal ${full.reference}`
          : `updated deal ${full.reference}`,
      entity: dealEntity(full),
      metadata: { changes },
    });
  }
  if (full.ownerId !== previousOwnerId) await notifyOwner(full, ctx, previousOwnerId);
  return full.toJSON();
};

/** Move a deal: open stages, won, lost (lostReason required), or back open from won/lost. */
const setDealStage = async (id, { stage, lostReason, lostNote }, ctx = {}) => {
  const deal = await getDealOrFail(id, ctx.actor);
  const from = deal.stage;
  if (from === stage) return deal.toJSON();
  if (stage === 'lost' && !lostReason) throw new ApiError(httpStatus.BAD_REQUEST, 'Choose why the deal was lost');
  const now = new Date();
  await deal.update({
    stage,
    stageChangedAt: now,
    closedAt: isOpenStage(stage) ? null : now,
    lostReason: stage === 'lost' ? lostReason : null,
    lostNote: stage === 'lost' ? lostNote || null : null,
    ...(stage !== 'won' && { wonOnline: false }),
  });
  const full = await loadDeal(id);
  const reopened = !isOpenStage(from) && isOpenStage(stage);
  const action =
    stage === 'won'
      ? activityActions.DEAL_WON
      : stage === 'lost'
        ? activityActions.DEAL_LOST
        : reopened
          ? activityActions.DEAL_REOPENED
          : activityActions.DEAL_STAGE_CHANGED;
  const description =
    stage === 'won'
      ? `won deal ${full.reference}`
      : stage === 'lost'
        ? `marked deal ${full.reference} lost`
        : reopened
          ? `reopened deal ${full.reference} (${stageLabel(stage)})`
          : `moved deal ${full.reference} to ${stageLabel(stage)}`;
  if (stage === 'won' || stage === 'lost') {
    // the owner (when someone else closed it) and the sales managers hear about a won deal;
    // a lost one only goes to its owner
    const money = notificationService.money(full.value, full.currency);
    await notificationService.notify({
      to: stage === 'won' ? [full.ownerId, { permission: SEE_ALL_PERMISSION }] : [full.ownerId],
      type: `deal.${stage}`,
      title: stage === 'won' ? `${full.reference} won · ${money}` : `${full.reference} was marked lost`,
      body: [full.title, stage === 'lost' && lostReason ? lostReason.replace(/_/g, ' ') : null].filter(Boolean).join(' · '),
      link: `/sales/${full.id}`,
      entity: { type: 'deal', id: full.id },
      actor: ctx.actor || null,
    });
  }
  await activityService.log(ctx, {
    action,
    description,
    entity: dealEntity(full),
    metadata: {
      changes: { stage: [from, stage] },
      ...(stage === 'won' && { value: Number(full.value) }),
      ...(lostReason && { reason: lostReason, note: lostNote || undefined }),
    },
  });
  return full.toJSON();
};

const deleteDeal = async (id, ctx = {}) => {
  const deal = await getDealOrFail(id, ctx.actor);
  const entity = dealEntity(deal);
  await sequelize.transaction(async (transaction) => {
    await Lead.update({ dealId: null }, { where: { dealId: deal.id }, transaction });
    await deal.destroy({ transaction });
  });
  await activityService.log(ctx, { action: activityActions.DEAL_DELETED, description: `deleted deal ${deal.reference}`, entity });
};

/* ----------------------------------------------------------------------------
 * Orders → won deals
 * ------------------------------------------------------------------------- */

/** "Create order" from a deal: link the order and mark the deal won. */
const markWonByOrder = async (dealId, order, ctx = {}) => {
  const deal = await Deal.findByPk(dealId);
  if (!deal) return null;
  const from = deal.stage;
  const now = new Date();
  await deal.update({
    orderId: order.id,
    ...(from !== 'won' && { stage: 'won', stageChangedAt: now, closedAt: now, lostReason: null, lostNote: null }),
  });
  const full = await loadDeal(dealId);
  await activityService.log(ctx, {
    action: from === 'won' ? activityActions.DEAL_UPDATED : activityActions.DEAL_WON,
    description: from === 'won' ? `linked order ${order.reference} to deal ${full.reference}` : `won deal ${full.reference} with order ${order.reference}`,
    entity: dealEntity(full),
    metadata: { changes: { stage: [from, 'won'] }, order: order.reference, value: Number(full.value) },
  });
  return full.toJSON();
};

/* ----------------------------------------------------------------------------
 * From the website
 * ------------------------------------------------------------------------- */

/** Deal automation must never fail a website submission: log and carry on. */
const safely = (what, fn) => async (...args) => {
  try {
    return await fn(...args);
  } catch (err) {
    logger.error(`Sales pipeline: could not ${what}: ${err.message}`);
    return null;
  }
};

/** Log + notify for a deal the website just opened. `alreadyTold`: the owner already heard about it (inquiry assignee). */
const announce = async (deal, description, alreadyTold = null) => {
  const full = await loadDeal(deal.id);
  await activityService.log(WEBSITE_CTX, {
    action: activityActions.DEAL_RECEIVED,
    description,
    entity: dealEntity(full),
    metadata: { stage: full.stage, owner: personName(full.owner) || 'Unassigned' },
  });
  if (!alreadyTold || full.ownerId !== alreadyTold) await notifyOwner(full, {}, null);
  // no rep to give it to: the people who hand deals out hear about it
  if (!full.ownerId) {
    await notificationService.notify({
      to: { permission: SEE_ALL_PERMISSION },
      type: 'deal.new',
      title: `New unassigned deal ${full.reference}`,
      body: [full.title, personName(full.contact)].filter(Boolean).join(' · '),
      link: `/sales/${full.id}`,
      entity: { type: 'deal', id: full.id },
      actorName: 'Website',
    });
  }
  return full;
};

/** A website inquiry landed in an inbox that creates deals: open one, or add it to the customer's open deal. */
const fromWebsiteInquiry = async (inquiry) => {
  const inbox = await InquiryInbox.findByPk(inquiry.inboxId, { attributes: ['id', 'createsDeals'] });
  if (!inbox?.createsDeals) return null;
  const brand = inquiry.brand || null;
  const existing = await findOpenDeal(inquiry.contactId, brand);
  if (existing) {
    if (!existing.inquiryId) await existing.update({ inquiryId: inquiry.id });
    await activityService.log(WEBSITE_CTX, {
      action: activityActions.DEAL_UPDATED,
      description: `added website inquiry ${inquiry.reference} to deal ${existing.reference}`,
      entity: dealEntity(existing),
      metadata: { inquiry: inquiry.reference },
    });
    return existing;
  }
  const deal = await sequelize.transaction(async (transaction) => {
    const ownerId = await ownerFor(inquiry.assigneeId, transaction);
    return insertDeal({
      fields: { title: inquiry.subject, brand, stage: 'new', source: 'website', inquiryId: inquiry.id },
      contactIds: [inquiry.contactId],
      items: await catalogLine(inquiry.productName, brand, transaction),
      ownerId,
      ctx: WEBSITE_CTX,
      transaction,
    });
  });
  return announce(deal, `opened deal ${deal.reference} from website inquiry ${inquiry.reference}`, inquiry.assigneeId);
};

/** A website demo request: open a deal at "Demo scheduled", or move the customer's open deal there. */
const fromWebsiteDemo = async (booking) => {
  const brand = booking.brand || null;
  const existing = await findOpenDeal(booking.contactId, brand);
  if (existing) {
    const from = existing.stage;
    const advance = stageIndex(from) < stageIndex('demo_scheduled');
    await existing.update({
      ...(!existing.bookingId && { bookingId: booking.id }),
      ...(advance && { stage: 'demo_scheduled', stageChangedAt: new Date() }),
    });
    await activityService.log(WEBSITE_CTX, {
      action: advance ? activityActions.DEAL_STAGE_CHANGED : activityActions.DEAL_UPDATED,
      description: advance
        ? `moved deal ${existing.reference} to Demo scheduled (website demo request ${booking.reference})`
        : `added website demo request ${booking.reference} to deal ${existing.reference}`,
      entity: dealEntity(existing),
      metadata: { demo: booking.reference, ...(advance && { changes: { stage: [from, 'demo_scheduled'] } }) },
    });
    return existing;
  }
  const deal = await sequelize.transaction(async (transaction) => {
    const ownerId = await ownerFor(booking.ownerId, transaction);
    const contact = await Contact.findByPk(booking.contactId, { include: [contactService.organizationInclude], transaction });
    const contactIds = await bookingCustomers(booking.id, transaction);
    return insertDeal({
      fields: {
        title: `${brand ? `${brandLabel(brand)} demo` : 'Demo'} · ${contact.organization?.name || personName(contact)}`,
        brand,
        stage: 'demo_scheduled',
        source: 'website',
        bookingId: booking.id,
      },
      contactIds: contactIds.length ? contactIds : [booking.contactId],
      items: await catalogLine(booking.productName, brand, transaction),
      ownerId,
      ctx: WEBSITE_CTX,
      transaction,
    });
  });
  return announce(deal, `opened deal ${deal.reference} from website demo request ${booking.reference}`);
};

/**
 * A website purchase (imported order). Per brand on the order: the customer's open deal for that
 * brand is won with this order, otherwise a new won deal records the sale.
 */
const recordWebsiteSale = async (order) => {
  const groups = new Map();
  (order.items || []).forEach((i) => {
    const key = i.brand || null;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  });
  const results = [];
  for (const [brand, lines] of groups) {
    const items = lines.map((i, position) => ({
      position,
      productId: i.productId || null,
      name: i.name,
      sku: i.sku || null,
      quantity: i.quantity,
      unitPrice: round(i.unitPrice),
      lineTotal: round(i.lineTotal),
    }));
    const placedAt = order.placedAt ? new Date(order.placedAt) : new Date();
    const existing = await findOpenDeal(order.contactId, brand);
    if (existing) {
      const from = existing.stage;
      await sequelize.transaction(async (transaction) => {
        await replaceItems(existing.id, items, transaction);
        await existing.update(
          { stage: 'won', wonOnline: true, orderId: order.id, value: valueOf(items), stageChangedAt: new Date(), closedAt: placedAt },
          { transaction }
        );
      });
      await notificationService.notify({
        to: [existing.ownerId, { permission: SEE_ALL_PERMISSION }],
        type: 'deal.won',
        title: `${existing.reference} won on the website · ${notificationService.money(valueOf(items), order.currency)}`,
        body: `${existing.title} · order ${order.reference}`,
        link: `/sales/${existing.id}`,
        entity: { type: 'deal', id: existing.id },
        actorName: 'Website',
      });
      await activityService.log(WEBSITE_CTX, {
        action: activityActions.DEAL_WON,
        description: `won deal ${existing.reference}: the customer bought on the website (${order.reference})`,
        entity: dealEntity(existing),
        metadata: { changes: { stage: [from, 'won'] }, order: order.reference, value: valueOf(items) },
      });
      results.push(existing);
    } else {
      const deal = await sequelize.transaction(async (transaction) =>
        insertDeal({
          fields: {
            title: `Website order ${order.reference}${brand ? ` · ${brandLabel(brand)}` : ''}`,
            brand,
            stage: 'won',
            wonOnline: true,
            source: 'website',
            orderId: order.id,
            currency: order.currency,
            closedAt: placedAt,
          },
          contactIds: [order.contactId],
          items,
          ownerId: null,
          ctx: WEBSITE_CTX,
          transaction,
        })
      );
      await activityService.log(WEBSITE_CTX, {
        action: activityActions.DEAL_WON,
        description: `recorded website sale ${order.reference} as deal ${deal.reference}`,
        entity: dealEntity(deal),
        metadata: { order: order.reference, value: valueOf(items) },
      });
      results.push(deal);
    }
  }
  return results;
};

/* ----------------------------------------------------------------------------
 * From a marketing lead (used by the lead service)
 * ------------------------------------------------------------------------- */

/** Open a deal at "Qualified" for a lead. ownerId: a sales person, or null = next rep in turn. */
const createFromLead = async (lead, { ownerId, title, value, notes }, ctx, transaction) => {
  if (ownerId) await assertAssignable(ownerId, OWNER_PERMISSION, 'the sales pipeline');
  const owner = ownerId || (await pickSalesRep(transaction));
  const contact = await Contact.findByPk(lead.contactId, { include: [contactService.organizationInclude], transaction });
  return insertDeal({
    fields: {
      title: title || (lead.interest ? `${lead.interest} · ${contact.organization?.name || personName(contact)}` : defaultTitle(contact, lead.brand)),
      brand: lead.brand || null,
      stage: 'qualified',
      source: 'marketing',
      leadId: lead.id,
      value: value || 0,
      notes: notes || lead.notes || null,
    },
    // everyone on the lead comes along, main contact first
    contactIds: (lead.people?.length ? [...lead.people].sort((a, b) => a.position - b.position).map((p) => p.contactId) : [lead.contactId]),
    ownerId: owner,
    ctx,
    transaction,
  });
};

module.exports = {
  OWNER_PERMISSION,
  SEE_ALL_PERMISSION,
  canSeeAll,
  loadDeal,
  getDealById,
  queryDeals,
  getDealStats,
  createDeal,
  updateDeal,
  setDealStage,
  deleteDeal,
  markWonByOrder,
  createFromLead,
  notifyOwner,
  dealEntity,
  pickSalesRep,
  fromWebsiteInquiry: safely('open a deal from a website inquiry', fromWebsiteInquiry),
  fromWebsiteDemo: safely('open a deal from a website demo request', fromWebsiteDemo),
  recordWebsiteSale: safely('record a website sale', recordWebsiteSale),
};

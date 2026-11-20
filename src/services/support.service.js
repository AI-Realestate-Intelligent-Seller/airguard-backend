const { Op, fn, col, literal, where: sqlWhere } = require('sequelize');
const { status: httpStatus } = require('http-status');
const { SupportTicket, TicketMessage, Contact, User, sequelize } = require('../models');
const ApiError = require('../utils/ApiError');
const { normalize, applyChanges, parseReference, personName } = require('../utils/records');
const { hasPermission } = require('../config/permissions');
const { activityActions, entityTypes } = require('../config/activity');
const { OPEN_TICKET_STATUSES, ticketStatuses } = require('../config/enums');
const activityService = require('./activity.service');
const emailService = require('./email.service');
const notificationService = require('./notification.service');
const contactService = require('./contact.service');
const { assertAssignable, userSummaryAttributes } = require('./staff.service');
const cache = require('./cache.service');

const contactInclude = {
  model: Contact,
  as: 'contact',
  attributes: ['id', 'firstName', 'lastName', 'email', 'phone', 'jobTitle'],
  include: [contactService.organizationInclude],
};
const assigneeInclude = { model: User, as: 'assignee', attributes: userSummaryAttributes };
const authorInclude = { model: User, as: 'author', attributes: userSummaryAttributes };

const DETAIL_FIELDS = ['subject', 'brand', 'productName', 'category', 'priority'];
const statusLabel = (value) => ticketStatuses.find((s) => s.value === value)?.label || value;
const ticketEntity = (t) => ({ type: entityTypes.TICKET, id: t.id, label: `${t.reference} · ${t.subject}` });

/** Priority as a number so "urgent first" sorting works. */
const priorityRank = literal(
  `CASE "SupportTicket"."priority" WHEN 'urgent' THEN 3 WHEN 'high' THEN 2 WHEN 'normal' THEN 1 ELSE 0 END`
);

/* ----------------------------------------------------------------------------
 * Queries
 * ------------------------------------------------------------------------- */

const getTicketOrFail = async (id) => {
  const ticket = await SupportTicket.findByPk(id, { include: [contactInclude, assigneeInclude] });
  if (!ticket) throw new ApiError(httpStatus.NOT_FOUND, 'Ticket not found');
  return ticket;
};

/** Ticket + full conversation (oldest first) + the customer's other tickets. */
const getTicketDetails = async (id) => {
  const ticket = await getTicketOrFail(id);
  const [messages, otherTickets] = await Promise.all([
    TicketMessage.findAll({ where: { ticketId: id }, include: [authorInclude], order: [['createdAt', 'ASC']] }),
    SupportTicket.findAll({
      where: { contactId: ticket.contactId, id: { [Op.ne]: id } },
      attributes: ['id', 'number', 'subject', 'status', 'priority', 'createdAt'],
      order: [['createdAt', 'DESC']],
      limit: 5,
    }),
  ]);
  return { ...ticket.toJSON(), messages, otherTickets };
};

/**
 * @param {Object} filter - { search, status ('open' = new+open+pending), priority ('urgent,high' ok), category, brand, assigneeId (uuid | 'unassigned'), contactId }
 * sortBy also accepts "priority:desc" (ranked urgent → low).
 */
const queryTickets = async (filter = {}, options = {}) => {
  const where = {};
  if (filter.status === 'open') where.status = { [Op.in]: OPEN_TICKET_STATUSES };
  else if (filter.status) where.status = filter.status;
  if (filter.priority) where.priority = { [Op.in]: filter.priority.split(',') };
  if (filter.category) where.category = filter.category;
  if (filter.brand) where.brand = filter.brand;
  if (filter.contactId) where.contactId = filter.contactId;
  if (filter.assigneeId === 'unassigned') where.assigneeId = null;
  else if (filter.assigneeId) where.assigneeId = filter.assigneeId;
  if (filter.search) {
    const term = `%${filter.search}%`;
    const number = parseReference(filter.search, 'TCK');
    where[Op.or] = [
      { subject: { [Op.iLike]: term } },
      sqlWhere(fn('concat_ws', ' ', col('contact.first_name'), col('contact.last_name')), { [Op.iLike]: term }),
      sqlWhere(col('contact.email'), { [Op.iLike]: term }),
      ...(number ? [{ number }] : []),
    ];
  }

  const include = [contactInclude, assigneeInclude];
  const sort = options.sortBy || 'lastMessageAt:desc';
  if (sort.startsWith('priority')) {
    const dir = sort.endsWith(':asc') ? 'ASC' : 'DESC';
    const limit = Math.max(parseInt(options.limit, 10) || 10, 1);
    const page = Math.max(parseInt(options.page, 10) || 1, 1);
    const { rows, count } = await SupportTicket.findAndCountAll({
      where,
      include,
      distinct: true,
      limit,
      offset: (page - 1) * limit,
      order: [
        [priorityRank, dir],
        ['lastMessageAt', 'DESC'],
      ],
    });
    return { results: rows, page, limit, totalPages: Math.ceil(count / limit), totalResults: count };
  }
  return SupportTicket.paginate(where, { ...options, sortBy: `${sort},createdAt:desc`, include });
};

const computeTicketStats = async (actor) => {
  const weekAgo = new Date(Date.now() - 7 * 864e5);
  const monthAgo = new Date(Date.now() - 30 * 864e5);
  const open = { [Op.in]: OPEN_TICKET_STATUSES };
  const [byStatus, unassigned, urgent, mine, resolvedWeek, [response]] = await Promise.all([
    SupportTicket.findAll({ attributes: ['status', [fn('COUNT', col('id')), 'count']], group: ['status'], raw: true }),
    SupportTicket.count({ where: { status: open, assigneeId: null } }),
    SupportTicket.count({ where: { status: open, priority: { [Op.in]: ['urgent', 'high'] } } }),
    actor ? SupportTicket.count({ where: { status: open, assigneeId: actor.id } }) : 0,
    SupportTicket.count({ where: { resolvedAt: { [Op.gte]: weekAgo } } }),
    sequelize.query(
      `SELECT AVG(EXTRACT(EPOCH FROM (first_response_at - created_at)) / 60)::int AS minutes
         FROM support_tickets WHERE first_response_at IS NOT NULL AND created_at >= :since`,
      { replacements: { since: monthAgo }, type: sequelize.QueryTypes.SELECT }
    ),
  ]);
  const counts = Object.fromEntries(byStatus.map((r) => [r.status, Number(r.count)]));
  return {
    byStatus: counts,
    open: OPEN_TICKET_STATUSES.reduce((sum, s) => sum + (counts[s] || 0), 0),
    unassigned,
    urgent,
    mine,
    resolvedWeek,
    avgFirstResponseMinutes: response?.minutes ?? null,
  };
};

/* ----------------------------------------------------------------------------
 * Mutations (all audited)
 * ------------------------------------------------------------------------- */

const addSystemNote = (ticketId, body, transaction) =>
  TicketMessage.create({ ticketId, authorType: 'system', body, isInternal: true }, { transaction });

/** Email the new assignee when someone else gave them the ticket. */
const notifyAssignee = (ticket, ctx, previousId) => {
  if (!ticket.assignee || ticket.assigneeId === previousId || ticket.assigneeId === ctx.actor?.id) return null;
  return notificationService.assignedToYou(ticket.assignee.email, {
    kind: 'ticket',
    record: ticket,
    assignee: ticket.assignee,
    assignedBy: ctx.actor,
  });
};

/** Assigning needs support:assign — except picking up an unassigned ticket yourself. */
const resolveAssignee = async (assigneeId, actor, current = null) => {
  if (assigneeId === undefined || assigneeId === (current ?? null)) return assigneeId;
  const selfClaim = actor && assigneeId === actor.id && !current;
  if (!selfClaim && actor && !hasPermission(actor.permissions, 'support:assign')) {
    throw new ApiError(httpStatus.FORBIDDEN, "You don't have permission to assign tickets");
  }
  if (assigneeId) await assertAssignable(assigneeId, 'support:read', 'customer support');
  return assigneeId;
};

const createTicket = async (rawBody, ctx = {}) => {
  const { contactId, contact: contactInput, message, notifyCustomer = false, ...body } = normalize(rawBody);
  const assigneeId = await resolveAssignee(body.assigneeId ?? null, ctx.actor);
  const now = new Date();

  const ticket = await sequelize.transaction(async (transaction) => {
    const contact = await contactService.resolveContact({ contactId, contact: contactInput }, ctx, {
      source: body.channel === 'phone' ? 'phone' : 'manual',
      transaction,
    });
    const created = await SupportTicket.create(
      {
        ...body,
        assigneeId,
        contactId: contact.id,
        status: assigneeId ? 'open' : 'new',
        lastMessageAt: now,
        createdById: ctx.actor?.id ?? null,
      },
      { transaction }
    );
    await TicketMessage.create({ ticketId: created.id, authorType: 'customer', body: message }, { transaction });
    return created;
  });

  const full = await getTicketOrFail(ticket.id);
  await activityService.log(ctx, {
    action: activityActions.TICKET_CREATED,
    description: `opened ticket ${full.reference} for ${personName(full.contact)}`,
    entity: ticketEntity(full),
    metadata: { priority: full.priority, category: full.category, assignee: personName(full.assignee) },
  });
  if (notifyCustomer) await emailService.send('ticketReceived', full.contact?.email, { ticket: full, message });
  await notifyAssignee(full, ctx, null);
  return full;
};

/** Website support form. */
const submitTicket = async (rawBody, ctx = {}) => {
  const { firstName, lastName, email, phone, organization, message, orderNumber, ...rest } = normalize(rawBody);
  const ticket = await sequelize.transaction(async (transaction) => {
    const contact = await contactService.findOrCreateContact(
      { firstName, lastName, email, phone, organizationName: organization },
      ctx,
      { source: 'website', transaction }
    );
    const created = await SupportTicket.create(
      { ...rest, contactId: contact.id, channel: 'web', status: 'new', priority: 'normal', lastMessageAt: new Date() },
      { transaction }
    );
    const body = orderNumber ? `${message}\n\nOrder number: ${orderNumber}` : message;
    await TicketMessage.create({ ticketId: created.id, authorType: 'customer', body }, { transaction });
    return created;
  });
  const full = await getTicketOrFail(ticket.id);
  await activityService.log(ctx, {
    action: activityActions.TICKET_RECEIVED,
    actorLabel: 'Website',
    description: `received ticket ${full.reference} from ${personName(full.contact)}`,
    entity: ticketEntity(full),
  });
  await emailService.send('ticketReceived', full.contact?.email, { ticket: full, message });
  await notificationService.notify({
    to: { permission: 'support:assign' },
    type: 'ticket.new',
    title: `New support ticket ${full.reference}`,
    body: [full.subject, personName(full.contact)].filter(Boolean).join(' · '),
    link: `/support/${full.id}`,
    entity: { type: 'ticket', id: full.id },
    actorName: 'Website',
  });
  return full;
};

const updateTicket = async (id, rawBody, ctx = {}) => {
  const body = normalize(rawBody);
  const ticket = await getTicketOrFail(id);
  const changes = applyChanges(ticket, body, DETAIL_FIELDS);
  if (Object.keys(changes).length) {
    await ticket.save();
    await activityService.log(ctx, {
      action: activityActions.TICKET_UPDATED,
      description: `updated ticket ${ticket.reference}`,
      entity: ticketEntity(ticket),
      metadata: { changes },
    });
  }
  return getTicketDetails(id);
};

const applyStatus = (ticket, status) => {
  ticket.status = status;
  if (status === 'resolved' || status === 'closed') ticket.resolvedAt = ticket.resolvedAt || new Date();
  else ticket.resolvedAt = null;
};

const setTicketStatus = async (id, status, ctx = {}) => {
  const ticket = await getTicketOrFail(id);
  if (ticket.status === status) return getTicketDetails(id);
  const from = ticket.status;
  await sequelize.transaction(async (transaction) => {
    applyStatus(ticket, status);
    await ticket.save({ transaction });
    await addSystemNote(
      ticket.id,
      `${personName(ctx.actor) || 'System'} changed the status from ${statusLabel(from)} to ${statusLabel(status)}`,
      transaction
    );
  });
  await activityService.log(ctx, {
    action: activityActions.TICKET_STATUS_CHANGED,
    description: `marked ticket ${ticket.reference} as ${statusLabel(status).toLowerCase()}`,
    entity: ticketEntity(ticket),
    metadata: { changes: { status: [from, status] } },
  });
  return getTicketDetails(id);
};

const assignTicket = async (id, assigneeId, ctx = {}) => {
  const ticket = await getTicketOrFail(id);
  const resolved = await resolveAssignee(assigneeId, ctx.actor, ticket.assigneeId);
  if (resolved === ticket.assigneeId) return getTicketDetails(id);
  const before = personName(ticket.assignee);
  const previousId = ticket.assigneeId;
  await sequelize.transaction(async (transaction) => {
    ticket.assigneeId = resolved;
    if (resolved && ticket.status === 'new') ticket.status = 'open';
    await ticket.save({ transaction });
    const assignee = resolved ? await User.findByPk(resolved, { attributes: userSummaryAttributes, transaction }) : null;
    const who = personName(ctx.actor) || 'System';
    await addSystemNote(
      ticket.id,
      assignee
        ? assignee.id === ctx.actor?.id
          ? `${who} took this ticket`
          : `${who} assigned this ticket to ${personName(assignee)}`
        : `${who} unassigned this ticket`,
      transaction
    );
  });
  const full = await getTicketOrFail(id);
  await activityService.log(ctx, {
    action: activityActions.TICKET_ASSIGNED,
    description: full.assignee
      ? `assigned ticket ${full.reference} to ${personName(full.assignee)}`
      : `unassigned ticket ${full.reference}`,
    entity: ticketEntity(full),
    metadata: { changes: { assignee: [before, personName(full.assignee)] } },
  });
  await notifyAssignee(full, ctx, previousId);
  return getTicketDetails(id);
};

/**
 * Add to the conversation.
 *   kind "reply"    — staff reply to the customer (default status after: pending)
 *   kind "note"     — internal note, never shown to the customer
 *   kind "customer" — log something the customer said (call, email) → status open
 * `status` overrides the status the ticket moves to.
 */
const addMessage = async (id, { body, kind = 'reply', status }, ctx = {}) => {
  const ticket = await getTicketOrFail(id);
  const now = new Date();
  const from = ticket.status;
  let nextStatus = status;
  if (!nextStatus && kind === 'reply' && ['new', 'open'].includes(ticket.status)) nextStatus = 'pending';
  if (!nextStatus && kind === 'customer') nextStatus = 'open';
  if (!nextStatus && kind === 'note' && ticket.status === 'new') nextStatus = 'open';

  await sequelize.transaction(async (transaction) => {
    await TicketMessage.create(
      {
        ticketId: ticket.id,
        authorType: kind === 'customer' ? 'customer' : 'staff',
        authorId: kind === 'customer' ? null : (ctx.actor?.id ?? null),
        body,
        isInternal: kind === 'note',
      },
      { transaction }
    );
    if (kind !== 'note') ticket.lastMessageAt = now;
    if (kind === 'reply' && !ticket.firstResponseAt) ticket.firstResponseAt = now;
    if (nextStatus && nextStatus !== ticket.status) applyStatus(ticket, nextStatus);
    await ticket.save({ transaction });
  });

  await activityService.log(ctx, {
    action: kind === 'note' ? activityActions.TICKET_NOTE_ADDED : activityActions.TICKET_REPLIED,
    description:
      kind === 'note'
        ? `added an internal note to ${ticket.reference}`
        : kind === 'customer'
          ? `logged a customer message on ${ticket.reference}`
          : `replied to ${ticket.reference}`,
    entity: ticketEntity(ticket),
    metadata: ticket.status !== from ? { changes: { status: [from, ticket.status] } } : undefined,
  });

  // a reply to the customer is emailed; `email` tells the CRM whether it went out
  let email = null;
  if (kind === 'reply') {
    const to = ticket.contact?.email;
    const sent = to
      ? await emailService.send('ticketReply', to, {
          ticket,
          body,
          author: ctx.actor,
          resolved: ['resolved', 'closed'].includes(ticket.status),
        })
      : false;
    email = { to: to || null, sent };
  }
  return { ...(await getTicketDetails(id)), email };
};

const deleteTicket = async (id, ctx = {}) => {
  const ticket = await getTicketOrFail(id);
  const entity = ticketEntity(ticket);
  await ticket.destroy();
  await activityService.log(ctx, {
    action: activityActions.TICKET_DELETED,
    description: `deleted ticket ${ticket.reference}`,
    entity,
  });
};

/** 6 aggregate queries plus a response-time average; cached per actor. */
const getTicketStats = cache.cached(
  (actor) => `ticket:stats:${actor?.id || 'anon'}`,
  { tags: ['tickets'] },
  computeTicketStats
);

module.exports = {
  getTicketDetails,
  queryTickets,
  getTicketStats,
  // every write below drops the 'tickets' tag once it succeeds
  ...cache.invalidating(['tickets'], {
    createTicket,
    submitTicket,
    updateTicket,
    setTicketStatus,
    assignTicket,
    addMessage,
    deleteTicket,
  }),
};

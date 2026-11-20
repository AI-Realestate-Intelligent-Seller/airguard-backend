const { Op, fn, col, where: sqlWhere } = require('sequelize');
const { status: httpStatus } = require('http-status');
const { Booking, BookingMember, Contact, User, sequelize } = require('../models');
const ApiError = require('../utils/ApiError');
const { normalize, applyChanges, parseReference, personName } = require('../utils/records');
const { hasPermission } = require('../config/permissions');
const { activityActions, entityTypes } = require('../config/activity');
const { OPEN_BOOKING_STATUSES, brands } = require('../config/enums');
const activityService = require('./activity.service');
const emailService = require('./email.service');
const notificationService = require('./notification.service');
const contactService = require('./contact.service');
const dealService = require('./deal.service');
const { assertAssignable, userSummaryAttributes } = require('./staff.service');
const cache = require('./cache.service');

const contactInclude = {
  model: Contact,
  as: 'contact',
  attributes: ['id', 'firstName', 'lastName', 'email', 'phone', 'jobTitle'],
  include: [contactService.organizationInclude],
};
const ownerInclude = { model: User, as: 'owner', attributes: userSummaryAttributes };
const createdByInclude = { model: User, as: 'createdBy', attributes: userSummaryAttributes };
/** Everyone in the meeting (separate query, so list pagination isn't affected). */
const membersInclude = {
  model: BookingMember,
  as: 'members',
  separate: true,
  order: [['position', 'ASC']],
  include: [
    // own copy: Sequelize mutates include objects, and sharing one with contactInclude breaks the parent query
    {
      model: Contact,
      as: 'contact',
      attributes: ['id', 'firstName', 'lastName', 'email', 'phone', 'jobTitle'],
      include: [{ ...contactService.organizationInclude }],
    },
    { model: User, as: 'user', attributes: userSummaryAttributes },
  ],
};
const MAX_MEMBERS = 25;

const DETAIL_FIELDS = [
  'brand',
  'productName',
  'type',
  'durationMinutes',
  'location',
  'notes',
  'customerMessage',
  'preferredDate',
  'preferredTime',
];

const brandLabel = (value) => brands.find((b) => b.value === value)?.label || value;
const bookingEntity = (b, contact) => ({
  type: entityTypes.BOOKING,
  id: b.id,
  label: `${b.reference} · ${personName(contact || b.contact) || 'Unknown'}`,
});

/* ----------------------------------------------------------------------------
 * Queries
 * ------------------------------------------------------------------------- */

const getBookingById = async (id) => {
  const booking = await Booking.findByPk(id, { include: [contactInclude, ownerInclude, createdByInclude, membersInclude] });
  if (!booking) throw new ApiError(httpStatus.NOT_FOUND, 'Demo booking not found');
  return booking;
};

/**
 * @param {Object} filter - { search, status ('open' = requested+scheduled), ownerId (uuid | 'unassigned'), brand, type, from, to }
 */
const queryBookings = async (filter = {}, options = {}) => {
  const where = {};
  if (filter.status === 'open') where.status = { [Op.in]: OPEN_BOOKING_STATUSES };
  else if (filter.status) where.status = filter.status;
  if (filter.ownerId === 'unassigned') where.ownerId = null;
  else if (filter.ownerId) where.ownerId = filter.ownerId;
  if (filter.brand) where.brand = filter.brand;
  if (filter.type) where.type = filter.type;
  if (filter.contactId) where.contactId = filter.contactId;
  if (filter.from || filter.to) {
    where.scheduledAt = { ...(filter.from && { [Op.gte]: filter.from }), ...(filter.to && { [Op.lte]: filter.to }) };
  }
  if (filter.search) {
    const term = `%${filter.search}%`;
    const number = parseReference(filter.search, 'DEM');
    where[Op.or] = [
      sqlWhere(fn('concat_ws', ' ', col('contact.first_name'), col('contact.last_name')), { [Op.iLike]: term }),
      sqlWhere(col('contact.email'), { [Op.iLike]: term }),
      sqlWhere(col('contact->organization.name'), { [Op.iLike]: term }),
      { productName: { [Op.iLike]: term } },
      ...(number ? [{ number }] : []),
    ];
  }
  return Booking.paginate(where, {
    sortBy: 'createdAt:desc',
    ...options,
    include: [contactInclude, ownerInclude, membersInclude],
  });
};

/** Scheduled demos in a date range, for the calendar/agenda view (not paginated). */
const listAgenda = async ({ from, to, ownerId }) => {
  const where = { status: { [Op.in]: ['scheduled', 'completed', 'no_show'] }, scheduledAt: { [Op.gte]: from, [Op.lt]: to } };
  if (ownerId === 'unassigned') where.ownerId = null;
  else if (ownerId) where.ownerId = ownerId;
  return Booking.findAll({
    where,
    include: [contactInclude, ownerInclude, membersInclude],
    order: [['scheduledAt', 'ASC']],
    limit: 500,
  });
};

const computeBookingStats = async (actor) => {
  const now = new Date();
  const weekAhead = new Date(now.getTime() + 7 * 864e5);
  const monthAgo = new Date(now.getTime() - 30 * 864e5);
  const quarterAgo = new Date(now.getTime() - 90 * 864e5);
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endOfDay = new Date(startOfDay.getTime() + 864e5);

  const [awaiting, upcoming, today, completedMonth, attended, noShows, mine, byStatus] = await Promise.all([
    Booking.count({ where: { status: 'requested' } }),
    Booking.count({ where: { status: 'scheduled', scheduledAt: { [Op.gte]: now, [Op.lt]: weekAhead } } }),
    Booking.count({ where: { status: 'scheduled', scheduledAt: { [Op.gte]: startOfDay, [Op.lt]: endOfDay } } }),
    Booking.count({ where: { status: 'completed', completedAt: { [Op.gte]: monthAgo } } }),
    Booking.count({ where: { status: 'completed', scheduledAt: { [Op.gte]: quarterAgo } } }),
    Booking.count({ where: { status: 'no_show', scheduledAt: { [Op.gte]: quarterAgo } } }),
    actor ? Booking.count({ where: { ownerId: actor.id, status: { [Op.in]: OPEN_BOOKING_STATUSES } } }) : 0,
    Booking.findAll({ attributes: ['status', [fn('COUNT', col('id')), 'count']], group: ['status'], raw: true }),
  ]);
  const held = attended + noShows;
  return {
    awaiting,
    upcoming,
    today,
    completedMonth,
    mine,
    noShowRate: held ? Math.round((noShows / held) * 100) : null,
    byStatus: Object.fromEntries(byStatus.map((r) => [r.status, Number(r.count)])),
  };
};

/* ----------------------------------------------------------------------------
 * Mutations (all audited)
 * ------------------------------------------------------------------------- */

/** Email the new owner when someone else gave them the demo. */
const notifyOwner = (booking, ctx, previousOwnerId) => {
  if (!booking.owner || booking.ownerId === previousOwnerId || booking.ownerId === ctx.actor?.id) return null;
  return notificationService.assignedToYou(booking.owner.email, {
    kind: 'demo',
    record: booking,
    assignee: booking.owner,
    assignedBy: ctx.actor,
  });
};

const canAssignOthers = (actor) => !actor || hasPermission(actor.permissions, 'demos:assign');

/** Owner changes need demos:assign — except taking an unowned booking yourself. */
const resolveOwner = async (ownerId, actor, currentOwnerId = null) => {
  if (ownerId === undefined) return undefined;
  if (ownerId === (currentOwnerId ?? null)) return ownerId;
  const selfClaim = actor && ownerId === actor.id && !currentOwnerId;
  if (!selfClaim && !canAssignOthers(actor)) {
    throw new ApiError(httpStatus.FORBIDDEN, "You don't have permission to assign demos");
  }
  if (ownerId) await assertAssignable(ownerId, 'demos:read', 'demo bookings');
  return ownerId;
};

/* ----------------------------------------------------------------------------
 * Members (customers + staff) and their emails
 * ------------------------------------------------------------------------- */

/**
 * [{ contactId } | { contact: {…new} } | { userId } | { guest: { email, name } }] →
 * [{ contactId } | { userId } | { guestEmail, guestName }] in order, without duplicates.
 * A guest whose email belongs to an active CRM user is added as that user instead.
 * At least one customer is required (the first one is the main contact).
 */
const resolveMembers = async (members, ctx, { source = 'manual', transaction } = {}) => {
  if (!members?.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Add at least one member');
  if (members.length > MAX_MEMBERS)
    throw new ApiError(httpStatus.BAD_REQUEST, `A demo can have at most ${MAX_MEMBERS} members`);
  const out = [];
  const seen = new Set();
  for (const m of members) {
    let entry;
    if (m.userId) {
      const user = await User.findOne({ where: { id: m.userId, isActive: true }, attributes: ['id'], transaction });
      if (!user) throw new ApiError(httpStatus.BAD_REQUEST, 'A selected team member is not available');
      entry = { userId: user.id };
    } else if (m.guest) {
      const email = m.guest.email.trim().toLowerCase();
      const user = await User.findOne({ where: { email, isActive: true }, attributes: ['id'], transaction });
      entry = user ? { userId: user.id } : { guestEmail: email, guestName: m.guest.name?.trim() || null };
    } else {
      const contact = await contactService.resolveContact({ contactId: m.contactId, contact: m.contact }, ctx, {
        source,
        transaction,
      });
      entry = { contactId: contact.id };
    }
    const key = entry.userId ? `u:${entry.userId}` : entry.guestEmail ? `g:${entry.guestEmail}` : `c:${entry.contactId}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(entry);
    }
  }
  if (!out.some((m) => m.contactId)) throw new ApiError(httpStatus.BAD_REQUEST, 'Add at least one customer to the demo');
  return out;
};

/** Replace the member list; the first customer becomes bookings.contact_id. */
const saveMembers = async (booking, members, transaction) => {
  await BookingMember.destroy({ where: { bookingId: booking.id }, transaction });
  await BookingMember.bulkCreate(
    members.map((m, position) => ({ bookingId: booking.id, ...m, position })),
    { transaction }
  );
  const main = members.find((m) => m.contactId).contactId;
  if (booking.contactId !== main) await booking.update({ contactId: main }, { transaction });
};

/** A member as a person: { person, isStaff, isGuest } (guests are team members invited by email). */
const memberPerson = (m) => {
  if (m.contactId || m.contact) return { person: m.contact, isStaff: false, isGuest: false };
  if (m.userId || m.user) return { person: m.user, isStaff: true, isGuest: false };
  const [firstName = null, ...rest] = (m.guestName || '').trim().split(/\s+/).filter(Boolean);
  return { person: { firstName, lastName: rest.join(' ') || null, email: m.guestEmail }, isStaff: true, isGuest: true };
};
const memberKey = (m) => (m.contactId ? `c:${m.contactId}` : m.userId ? `u:${m.userId}` : `g:${m.guestEmail}`);
const memberNames = (booking) => (booking.members || []).map((m) => personName(memberPerson(m).person)).join(', ');

/**
 * Email every member once per address (the owner hears about assignments separately; add them
 * as a member to get the invitations too). `only` limits it to some member keys (people just
 * added). Returns how many emails were accepted.
 */
const notifyMembers = async (booking, template, data = {}, { only } = {}) => {
  const people = (booking.members || []).filter((m) => !only || only.has(memberKey(m))).map(memberPerson);
  const sentTo = new Set();
  let sent = 0;
  for (const { person, isStaff, isGuest } of people) {
    const email = person?.email?.toLowerCase();
    if (email && !sentTo.has(email)) {
      sentTo.add(email);
      if (await emailService.send(template, email, { ...data, booking, recipient: person, isStaff, isGuest })) sent += 1;
    }
  }
  return sent;
};

/** Legacy single-customer bodies ({ contactId } / { contact }) become a one-member list. */
const membersFromBody = ({ members, contactId, contact }) => members || [contactId ? { contactId } : { contact }];

const createBooking = async (rawBody, ctx = {}) => {
  const { contactId, contact: contactInput, members: memberInput, notifyCustomer = false, ...body } = normalize(rawBody);
  const ownerId = await resolveOwner(body.ownerId ?? null, ctx.actor);
  if (body.scheduledAt && new Date(body.scheduledAt) < new Date(Date.now() - 864e5)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'The demo time is in the past');
  }

  const booking = await sequelize.transaction(async (transaction) => {
    const members = await resolveMembers(membersFromBody({ members: memberInput, contactId, contact: contactInput }), ctx, {
      source: body.source || 'manual',
      transaction,
    });
    const created = await Booking.create(
      {
        ...body,
        ownerId,
        contactId: members.find((m) => m.contactId).contactId,
        status: body.scheduledAt ? 'scheduled' : 'requested',
        createdById: ctx.actor?.id ?? null,
      },
      { transaction }
    );
    await saveMembers(created, members, transaction);
    return created;
  });

  const full = await getBookingById(booking.id);
  await activityService.log(ctx, {
    action: activityActions.BOOKING_CREATED,
    description: `logged a ${brandLabel(full.brand)} demo for ${personName(full.contact)}`,
    entity: bookingEntity(full),
    metadata: {
      status: full.status,
      scheduledAt: full.scheduledAt,
      owner: personName(full.owner),
      members: memberNames(full),
    },
  });
  if (notifyCustomer && full.scheduledAt) await notifyMembers(full, 'demoScheduled');
  await notifyOwner(full, ctx, null);
  return full;
};

/** Website demo request — no signed-in user, creates/links the contact by email. */
const requestDemo = async (rawBody, ctx = {}) => {
  const { firstName, lastName, email, phone, organization, jobTitle, message, ...rest } = normalize(rawBody);
  const booking = await sequelize.transaction(async (transaction) => {
    const contact = await contactService.findOrCreateContact(
      { firstName, lastName, email, phone, jobTitle, organizationName: organization },
      ctx,
      { source: 'website', transaction }
    );
    const created = await Booking.create(
      { ...rest, customerMessage: message, contactId: contact.id, status: 'requested', source: 'website' },
      { transaction }
    );
    await BookingMember.create({ bookingId: created.id, contactId: contact.id, position: 0 }, { transaction });
    return created;
  });
  const full = await getBookingById(booking.id);
  await activityService.log(ctx, {
    action: activityActions.BOOKING_REQUESTED,
    actorLabel: 'Website',
    description: `received a ${brandLabel(full.brand)} demo request from ${personName(full.contact)}`,
    entity: bookingEntity(full),
  });
  await emailService.send('demoRequestReceived', full.contact?.email, { booking: full });
  await notificationService.notify({
    to: { permission: 'demos:assign' },
    type: 'demo.requested',
    title: `New demo request ${full.reference}`,
    body: [`${brandLabel(full.brand)} demo`, personName(full.contact), full.contact?.organization?.name].filter(Boolean).join(' · '),
    link: `/demos?booking=${full.id}`,
    entity: { type: 'booking', id: full.id },
    actorName: 'Website',
  });
  // opens a deal at "Demo scheduled" (or moves the customer's open deal there); never fails the form
  await dealService.fromWebsiteDemo(full);
  return full;
};

const updateBooking = async (id, rawBody, ctx = {}) => {
  const body = normalize(rawBody);
  const booking = await getBookingById(id);
  const changes = applyChanges(booking, body, DETAIL_FIELDS);
  if (Object.keys(changes).length) {
    await booking.save();
    await activityService.log(ctx, {
      action: activityActions.BOOKING_UPDATED,
      description: `updated demo ${booking.reference}`,
      entity: bookingEntity(booking),
      metadata: { changes },
    });
  }
  return getBookingById(id);
};

/** Schedule or reschedule. Allowed from any status except completed. */
const scheduleBooking = async (id, rawBody, ctx = {}) => {
  const { notifyCustomer = true, ...body } = normalize(rawBody);
  const booking = await getBookingById(id);
  const previousOwnerId = booking.ownerId;
  if (booking.status === 'completed') throw new ApiError(httpStatus.BAD_REQUEST, 'This demo has already been completed');

  const previous = booking.scheduledAt;
  const wasScheduled = booking.status === 'scheduled';
  const ownerId = await resolveOwner(body.ownerId, ctx.actor, booking.ownerId);

  booking.set({
    scheduledAt: body.scheduledAt,
    status: 'scheduled',
    cancelReason: null,
    ...(body.durationMinutes && { durationMinutes: body.durationMinutes }),
    ...(body.location !== undefined && { location: body.location }),
    ...(body.type && { type: body.type }),
    ...(ownerId !== undefined && { ownerId }),
  });
  await booking.save();
  const full = await getBookingById(id);
  await activityService.log(ctx, {
    action: activityActions.BOOKING_SCHEDULED,
    description: `${wasScheduled ? 'rescheduled' : 'scheduled'} demo ${full.reference}`,
    entity: bookingEntity(full),
    metadata: { scheduledAt: full.scheduledAt, ...(wasScheduled && { previous }), owner: personName(full.owner) },
  });
  if (notifyCustomer) await notifyMembers(full, 'demoScheduled', { rescheduled: wasScheduled });
  await notifyOwner(full, ctx, previousOwnerId);
  return full;
};

const assignBooking = async (id, ownerId, ctx = {}) => {
  const booking = await getBookingById(id);
  const resolved = await resolveOwner(ownerId, ctx.actor, booking.ownerId);
  if (resolved === booking.ownerId) return booking;
  const before = personName(booking.owner);
  const previousOwnerId = booking.ownerId;
  booking.ownerId = resolved;
  await booking.save();
  const full = await getBookingById(id);
  await activityService.log(ctx, {
    action: activityActions.BOOKING_ASSIGNED,
    description: full.owner
      ? `assigned demo ${full.reference} to ${personName(full.owner)}`
      : `unassigned demo ${full.reference}`,
    entity: bookingEntity(full),
    metadata: { changes: { owner: [before, personName(full.owner)] } },
  });
  await notifyOwner(full, ctx, previousOwnerId);
  return full;
};

const TRANSITIONS = {
  complete: {
    from: ['scheduled', 'no_show'],
    to: 'completed',
    action: activityActions.BOOKING_COMPLETED,
    verb: 'marked demo %s as completed',
  },
  no_show: {
    from: ['scheduled'],
    to: 'no_show',
    action: activityActions.BOOKING_NO_SHOW,
    verb: 'marked demo %s as a no-show',
  },
  cancel: {
    from: ['requested', 'scheduled'],
    to: 'cancelled',
    action: activityActions.BOOKING_CANCELLED,
    verb: 'cancelled demo %s',
  },
  reopen: {
    from: ['cancelled', 'no_show'],
    to: 'requested',
    action: activityActions.BOOKING_UPDATED,
    verb: 'reopened demo %s',
  },
};

/** complete { outcome } · no_show { notes } · cancel { reason } · reopen */
const transitionBooking = async (id, transition, rawBody = {}, ctx = {}) => {
  const rule = TRANSITIONS[transition];
  const { notifyCustomer = true, ...body } = normalize(rawBody);
  const booking = await getBookingById(id);
  if (!rule.from.includes(booking.status)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `A ${booking.status.replace('_', '-')} demo can't be changed that way`);
  }
  const from = booking.status;
  booking.status = rule.to;
  if (transition === 'complete') {
    booking.completedAt = new Date();
    if (body.outcome) booking.outcome = body.outcome;
  }
  if (transition === 'no_show' && body.notes) booking.outcome = body.notes;
  if (transition === 'cancel') booking.cancelReason = body.reason || null;
  if (transition === 'reopen') {
    booking.scheduledAt = null;
    booking.cancelReason = null;
  }
  await booking.save();
  const full = await getBookingById(id);
  await activityService.log(ctx, {
    action: rule.action,
    description: rule.verb.replace('%s', full.reference),
    entity: bookingEntity(full),
    metadata: {
      changes: { status: [from, rule.to] },
      ...(body.reason && { reason: body.reason }),
      ...(body.outcome && { outcome: body.outcome }),
    },
  });
  if (transition === 'cancel' && notifyCustomer) await notifyMembers(full, 'demoCancelled', { reason: body.reason });
  return full;
};

/**
 * Replace who's in the meeting. When the demo is scheduled and `notify` is on, people who were
 * just added get the invitation (everyone else already has it). Returns the booking + `emailed`.
 */
const updateMembers = async (id, { members, notify = true }, ctx = {}) => {
  const booking = await getBookingById(id);
  const before = memberNames(booking);
  const previous = new Set((booking.members || []).map(memberKey));
  await sequelize.transaction(async (transaction) => {
    const resolved = await resolveMembers(members, ctx, { transaction });
    await saveMembers(booking, resolved, transaction);
  });
  const full = await getBookingById(id);
  const after = memberNames(full);
  if (after !== before) {
    await activityService.log(ctx, {
      action: activityActions.BOOKING_UPDATED,
      description: `changed the members of demo ${full.reference}`,
      entity: bookingEntity(full),
      metadata: { changes: { members: [before, after] } },
    });
  }
  const added = new Set((full.members || []).map(memberKey).filter((k) => !previous.has(k)));
  const emailed =
    notify && full.status === 'scheduled' && added.size
      ? await notifyMembers(full, 'demoScheduled', {}, { only: added })
      : 0;
  return { booking: full, emailed };
};

const deleteBooking = async (id, ctx = {}) => {
  const booking = await getBookingById(id);
  const entity = bookingEntity(booking);
  await booking.destroy();
  await activityService.log(ctx, {
    action: activityActions.BOOKING_DELETED,
    description: `deleted demo ${booking.reference}`,
    entity,
  });
};

/** 8 aggregate queries; cached per actor ("mine" is actor-specific). */
const getBookingStats = cache.cached(
  (actor) => `booking:stats:${actor?.id || 'anon'}`,
  { tags: ['bookings'] },
  computeBookingStats
);

module.exports = {
  getBookingById,
  queryBookings,
  listAgenda,
  getBookingStats,
  // every write below drops the 'bookings' tag once it succeeds
  ...cache.invalidating(['bookings'], {
    createBooking,
    requestDemo,
    updateBooking,
    scheduleBooking,
    assignBooking,
    transitionBooking,
    updateMembers,
    deleteBooking,
  }),
};

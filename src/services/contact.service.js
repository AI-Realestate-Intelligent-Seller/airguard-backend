const { Op, fn, col, where: sqlWhere } = require('sequelize');
const { status: httpStatus } = require('http-status');
const { Contact, Organization, Booking, SupportTicket, NewsletterSubscription, Order } = require('../models');
const ApiError = require('../utils/ApiError');
const { normalize, applyChanges } = require('../utils/records');
const { activityActions, entityTypes } = require('../config/activity');
const activityService = require('./activity.service');

const organizationInclude = { model: Organization, as: 'organization', attributes: ['id', 'name', 'website'] };
const CONTACT_FIELDS = ['firstName', 'lastName', 'email', 'phone', 'jobTitle', 'source', 'notes'];

const contactEntity = (c) => ({ type: entityTypes.CONTACT, id: c.id, label: c.fullName });

/** Find an organization by name (case-insensitive) or create it. */
const findOrCreateOrganization = async (name, ctx = {}, transaction) => {
  const clean = name?.trim();
  if (!clean) return null;
  const existing = await Organization.findOne({
    where: sqlWhere(fn('lower', col('name')), clean.toLowerCase()),
    transaction,
  });
  if (existing) return existing;
  return Organization.create({ name: clean, createdById: ctx.actor?.id ?? null }, { transaction });
};

const getContactById = async (id) => {
  const contact = await Contact.findByPk(id, { include: [organizationInclude] });
  if (!contact) throw new ApiError(httpStatus.NOT_FOUND, 'Contact not found');
  return contact;
};

/** Contact + what they have with us (counts) — for record side panels. */
const getContactDetails = async (id) => {
  const contact = await getContactById(id);
  const [bookings, tickets, orders, subscription] = await Promise.all([
    Booking.count({ where: { contactId: id } }),
    SupportTicket.count({ where: { contactId: id } }),
    Order.count({ where: { contactId: id } }),
    contact.email ? NewsletterSubscription.findOne({ where: { email: contact.email }, attributes: ['id', 'status'] }) : null,
  ]);
  return { ...contact.toJSON(), counts: { bookings, tickets, orders }, newsletter: subscription?.status ?? null };
};

const queryContacts = async (filter = {}, options = {}) => {
  const where = {};
  if (filter.search) {
    const term = `%${filter.search}%`;
    where[Op.or] = [
      sqlWhere(fn('concat_ws', ' ', col('Contact.first_name'), col('Contact.last_name')), { [Op.iLike]: term }),
      { email: { [Op.iLike]: term } },
      { phone: { [Op.iLike]: term } },
      sqlWhere(col('organization.name'), { [Op.iLike]: term }),
    ];
  }
  return Contact.paginate(where, { sortBy: 'firstName:asc', ...options, include: [organizationInclude] });
};

const createContact = async (rawBody, ctx = {}, { transaction, log = true } = {}) => {
  const { organizationName, ...body } = normalize(rawBody);
  if (body.email && (await Contact.findOne({ where: { email: body.email.toLowerCase() }, transaction }))) {
    throw new ApiError(httpStatus.CONFLICT, 'A contact with this email already exists');
  }
  const organization = await findOrCreateOrganization(organizationName, ctx, transaction);
  const contact = await Contact.create(
    { ...body, organizationId: organization?.id ?? null, createdById: ctx.actor?.id ?? null },
    { transaction }
  );
  if (log) {
    await activityService.log(ctx, {
      action: activityActions.CONTACT_CREATED,
      description: `added contact ${contact.fullName}`,
      entity: contactEntity(contact),
      metadata: { source: contact.source },
    });
  }
  return contact;
};

const updateContact = async (id, rawBody, ctx = {}) => {
  const { organizationName, ...body } = normalize(rawBody);
  const contact = await getContactById(id);
  if (body.email && body.email.toLowerCase() !== contact.email) {
    const clash = await Contact.findOne({ where: { email: body.email.toLowerCase() } });
    if (clash) throw new ApiError(httpStatus.CONFLICT, 'A contact with this email already exists');
  }
  const changes = applyChanges(contact, body, CONTACT_FIELDS);
  if (organizationName !== undefined) {
    const org = await findOrCreateOrganization(organizationName, ctx);
    if ((org?.id ?? null) !== contact.organizationId) {
      changes.organization = [contact.organization?.name ?? null, org?.name ?? null];
      contact.organizationId = org?.id ?? null;
    }
  }
  if (Object.keys(changes).length) {
    await contact.save();
    await activityService.log(ctx, {
      action: activityActions.CONTACT_UPDATED,
      description: `updated contact ${contact.fullName}`,
      entity: contactEntity(contact),
      metadata: { changes },
    });
  }
  return getContactById(id);
};

/**
 * Used by every inbound form (website demo request, support form): match on email,
 * otherwise create. Existing contacts only get blanks filled in — never overwritten.
 */
const findOrCreateContact = async (input, ctx = {}, { source = 'website', transaction } = {}) => {
  const data = normalize(input);
  const email = data.email?.toLowerCase();
  if (email) {
    const existing = await Contact.findOne({ where: { email }, include: [organizationInclude], transaction });
    if (existing) {
      ['firstName', 'lastName', 'phone', 'jobTitle'].forEach((f) => {
        if (data[f] && !existing[f]) existing[f] = data[f];
      });
      if (data.organizationName && !existing.organizationId) {
        const org = await findOrCreateOrganization(data.organizationName, ctx, transaction);
        existing.organizationId = org.id;
      }
      if (existing.changed()) await existing.save({ transaction });
      return existing;
    }
  }
  const contact = await createContact(
    {
      firstName: data.firstName,
      lastName: data.lastName,
      email,
      phone: data.phone,
      jobTitle: data.jobTitle,
      organizationName: data.organizationName,
      source,
    },
    ctx,
    { transaction, log: false }
  );
  return contact;
};

/** Record bodies carry either `contactId` (existing) or `contact` (new person, created inline). */
const resolveContact = async ({ contactId, contact }, ctx, { source = 'manual', transaction } = {}) => {
  if (contactId) {
    const found = await Contact.findByPk(contactId, { transaction });
    if (!found) throw new ApiError(httpStatus.BAD_REQUEST, 'Selected contact does not exist');
    return found;
  }
  if (contact) return findOrCreateContact(contact, ctx, { source, transaction });
  throw new ApiError(httpStatus.BAD_REQUEST, 'A contact is required');
};

/**
 * Several customers at once (deals, leads): each item is { contactId } or { contact }. Returns the
 * contacts in order without duplicates (the same person picked twice, or a new entry whose email
 * matches someone already listed).
 */
const resolveContacts = async (list = [], ctx, { source = 'manual', transaction } = {}) => {
  const out = [];
  for (const item of list) {
    const contact = await resolveContact(item, ctx, { source, transaction });
    if (!out.some((c) => c.id === contact.id)) out.push(contact);
  }
  if (!out.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Add at least one customer');
  return out;
};

module.exports = {
  organizationInclude,
  resolveContacts,
  getContactById,
  getContactDetails,
  queryContacts,
  createContact,
  updateContact,
  findOrCreateContact,
  resolveContact,
  findOrCreateOrganization,
};

const { Op, fn, col, literal, where: sqlWhere } = require('sequelize');
const { status: httpStatus } = require('http-status');
const { Lead, LeadContact, Deal, Contact, Organization, User, sequelize } = require('../models');
const ApiError = require('../utils/ApiError');
const { normalize, applyChanges, parseReference, personName } = require('../utils/records');
const { activityActions, entityTypes } = require('../config/activity');
const { OPEN_LEAD_STATUSES, OPEN_DEAL_STAGES, leadStatuses, brands } = require('../config/enums');
const logger = require('../config/logger');
const activityService = require('./activity.service');
const contactService = require('./contact.service');
const dealService = require('./deal.service');
const notificationService = require('./notification.service');
const { assertAssignable, userSummaryAttributes } = require('./staff.service');

/**
 * Marketing leads: people interested but not ready for sales.
 *   new → contacted → qualified → converted ("Send to sales" opens a deal); disqualified on the side
 */

const OWNER_PERMISSION = 'leads:update';
const DETAIL_FIELDS = ['brand', 'interest', 'source', 'notes'];
const statusLabel = (v) => leadStatuses.find((s) => s.value === v)?.label || v;
const leadEntity = (l, contact) => ({
  type: entityTypes.LEAD,
  id: l.id,
  label: `${l.reference} · ${personName(contact || l.contact) || 'Unknown'}`,
});

const contactInclude = () => ({
  model: Contact,
  as: 'contact',
  attributes: ['id', 'firstName', 'lastName', 'email', 'phone', 'jobTitle'],
  include: [{ ...contactService.organizationInclude }],
});
const ownerInclude = () => ({ model: User, as: 'owner', attributes: userSummaryAttributes });
const dealInclude = () => ({ model: Deal, as: 'deal', attributes: ['id', 'number', 'stage', 'title'] });
/** Every customer on the lead → `contacts` in the JSON (main contact first). */
const peopleInclude = () => ({ model: LeadContact, as: 'people', separate: true, order: [['position', 'ASC']], include: [contactInclude()] });

/** EXISTS over the lead's customers (lc = lead_contacts, c = contacts, o = organizations); :named values escaped. */
const hasCustomer = (condition, replacements) =>
  literal(
    `EXISTS (SELECT 1 FROM lead_contacts lc JOIN contacts c ON c.id = lc.contact_id LEFT JOIN organizations o ON o.id = c.organization_id WHERE lc.lead_id = "Lead"."id" AND ${condition.replace(/:(\w+)/g, (_, k) => sequelize.escape(replacements[k]))})`
  );

const customerNames = (lead) => (lead.people || []).map((p) => personName(p.contact)).join(', ');

/** The lead's customers, in order; the first is the main contact (leads.contact_id). */
const setCustomers = async (lead, contactIds, transaction) => {
  const ids = [...new Set(contactIds)];
  await LeadContact.destroy({ where: { leadId: lead.id }, transaction });
  await LeadContact.bulkCreate(
    ids.map((contactId, position) => ({ leadId: lead.id, contactId, position })),
    { transaction }
  );
  if (lead.contactId !== ids[0]) await lead.update({ contactId: ids[0] }, { transaction });
};

const loadLead = (id, transaction) =>
  Lead.findByPk(id, {
    include: [contactInclude(), peopleInclude(), ownerInclude(), dealInclude(), { model: User, as: 'createdBy', attributes: userSummaryAttributes }],
    transaction,
  });

const getLeadOrFail = async (id) => {
  const lead = await loadLead(id);
  if (!lead) throw new ApiError(httpStatus.NOT_FOUND, 'Lead not found');
  return lead;
};

const getLeadById = async (id) => (await getLeadOrFail(id)).toJSON();

/** @param {Object} filter - { search, status ('open' | value), brand, source, ownerId (uuid | 'unassigned') } */
const queryLeads = async (filter = {}, options = {}) => {
  const where = {};
  if (filter.status === 'open') where.status = { [Op.in]: OPEN_LEAD_STATUSES };
  else if (filter.status) where.status = filter.status;
  if (filter.brand) where.brand = filter.brand;
  if (filter.source) where.source = filter.source;
  if (filter.ownerId === 'unassigned') where.ownerId = null;
  else if (filter.ownerId) where.ownerId = filter.ownerId;
  if (filter.search) {
    const term = `%${filter.search}%`;
    const number = parseReference(filter.search, 'LEAD');
    where[Op.or] = [
      { interest: { [Op.iLike]: term } },
      sqlWhere(fn('concat_ws', ' ', col('contact.first_name'), col('contact.last_name')), { [Op.iLike]: term }),
      sqlWhere(col('contact.email'), { [Op.iLike]: term }),
      sqlWhere(col('contact.phone'), { [Op.iLike]: term }),
      sqlWhere(col('contact->organization.name'), { [Op.iLike]: term }),
      hasCustomer(
        `(concat_ws(' ', c.first_name, c.last_name) ILIKE :t OR c.email ILIKE :t OR c.phone ILIKE :t OR o.name ILIKE :t)`,
        { t: term }
      ),
      ...(number ? [{ number }] : []),
    ];
  }
  const page = await Lead.paginate(where, {
    sortBy: 'createdAt:desc',
    ...options,
    include: [contactInclude(), ownerInclude(), dealInclude(), peopleInclude()],
  });
  return { ...page, results: page.results.map((l) => l.toJSON()) };
};

const getLeadStats = async () => {
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const [byStatus, convertedMonth] = await Promise.all([
    Lead.findAll({ attributes: ['status', [fn('COUNT', col('id')), 'count']], group: ['status'], raw: true }),
    Lead.count({ where: { status: 'converted', convertedAt: { [Op.gte]: monthStart } } }),
  ]);
  const counts = Object.fromEntries(byStatus.map((r) => [r.status, Number(r.count)]));
  return {
    byStatus: counts,
    open: OPEN_LEAD_STATUSES.reduce((n, s) => n + (counts[s] || 0), 0),
    convertedMonth,
  };
};

const resolveOwner = async (ownerId) => {
  if (ownerId) await assertAssignable(ownerId, OWNER_PERMISSION, 'leads');
  return ownerId ?? null;
};

/** body: { customers: [{ contactId } | { contact }] (or one contactId | contact), brand, interest, source, status, ownerId, notes } */
const createLead = async (rawBody, ctx = {}) => {
  const { contactId, contact: contactInput, customers, ownerId: rawOwner, status = 'new', ...body } = normalize(rawBody);
  const ownerId = await resolveOwner(rawOwner === undefined ? (ctx.actor?.id ?? null) : rawOwner);
  const created = await sequelize.transaction(async (transaction) => {
    const people = await contactService.resolveContacts(customers?.length ? customers : [{ contactId, contact: contactInput }], ctx, {
      source: 'manual',
      transaction,
    });
    const ids = people.map((c) => c.id);
    const open = await LeadContact.findOne({
      where: { contactId: { [Op.in]: ids } },
      include: [{ model: Lead, as: 'lead', where: { status: { [Op.in]: OPEN_LEAD_STATUSES } }, attributes: ['id', 'number'] }],
      transaction,
    });
    if (open) {
      const who = people.find((c) => c.id === open.contactId);
      throw new ApiError(httpStatus.CONFLICT, `${open.lead.reference} is already open for ${personName(who) || 'this person'}`);
    }
    const lead = await Lead.create(
      {
        ...body,
        status,
        contactId: ids[0],
        ownerId,
        source: body.source || 'manual',
        lastContactedAt: status === 'contacted' ? new Date() : null,
        createdById: ctx.actor?.id ?? null,
      },
      { transaction }
    );
    await setCustomers(lead, ids, transaction);
    return lead;
  });
  const full = await loadLead(created.id);
  await activityService.log(ctx, {
    action: activityActions.LEAD_CREATED,
    description: `added lead ${full.reference}`,
    entity: leadEntity(full),
    metadata: { source: full.source, brand: full.brand, owner: personName(full.owner), customers: customerNames(full) },
  });
  return full.toJSON();
};

/** Details, owner and status (not "converted": that's Send to sales). */
const updateLead = async (id, rawBody, ctx = {}) => {
  const { ownerId, status, disqualifiedReason, customers, ...body } = normalize(rawBody);
  const lead = await getLeadOrFail(id);
  if (lead.status === 'converted' && status && status !== 'converted')
    throw new ApiError(httpStatus.BAD_REQUEST, `This lead is already with sales on ${lead.deal?.reference || 'a deal'}`);
  const changes = applyChanges(lead, body, DETAIL_FIELDS);
  if (customers) {
    await sequelize.transaction(async (transaction) => {
      const people = await contactService.resolveContacts(customers, ctx, { source: 'manual', transaction });
      const ids = people.map((c) => c.id);
      if (ids.join() !== (lead.people || []).map((p) => p.contactId).join()) {
        changes.customers = [customerNames(lead), people.map((c) => personName(c)).join(', ')];
        await setCustomers(lead, ids, transaction);
      }
    });
  }
  if (ownerId !== undefined && ownerId !== lead.ownerId) {
    await resolveOwner(ownerId);
    changes.owner = [personName(lead.owner), ownerId ? personName(await User.findByPk(ownerId)) : null];
    lead.ownerId = ownerId;
  }
  let statusChange = null;
  if (status && status !== lead.status) {
    statusChange = [lead.status, status];
    lead.status = status;
    if (status === 'contacted') lead.lastContactedAt = new Date();
  }
  if (lead.status === 'disqualified') {
    if (disqualifiedReason !== undefined) lead.disqualifiedReason = disqualifiedReason;
  } else lead.disqualifiedReason = null;
  await lead.save();
  const full = await loadLead(id);
  if (statusChange) {
    await activityService.log(ctx, {
      action: activityActions.LEAD_STATUS_CHANGED,
      description: `marked lead ${full.reference} ${statusLabel(status).toLowerCase()}`,
      entity: leadEntity(full),
      metadata: { changes: { status: statusChange }, ...(full.disqualifiedReason && { reason: full.disqualifiedReason }) },
    });
  }
  if (Object.keys(changes).length) {
    await activityService.log(ctx, {
      action: activityActions.LEAD_UPDATED,
      description: `updated lead ${full.reference}`,
      entity: leadEntity(full),
      metadata: { changes },
    });
  }
  return full.toJSON();
};

/** "Send to sales": open a deal at Qualified and mark the lead converted. body: { ownerId, title, value, notes } */
const convertLead = async (id, rawBody = {}, ctx = {}) => {
  const body = normalize(rawBody);
  const lead = await getLeadOrFail(id);
  if (lead.status === 'converted') throw new ApiError(httpStatus.BAD_REQUEST, `This lead is already with sales on ${lead.deal?.reference || 'a deal'}`);
  if (lead.status !== 'qualified') throw new ApiError(httpStatus.BAD_REQUEST, 'Mark the lead qualified before sending it to sales');
  const deal = await sequelize.transaction(async (transaction) => {
    const created = await dealService.createFromLead(lead, body, ctx, transaction);
    await lead.update({ status: 'converted', convertedAt: new Date(), dealId: created.id }, { transaction });
    return created;
  });
  const fullDeal = await dealService.loadDeal(deal.id);
  const full = await loadLead(id);
  await activityService.log(ctx, {
    action: activityActions.LEAD_CONVERTED,
    description: `sent lead ${full.reference} to sales as deal ${fullDeal.reference}`,
    entity: leadEntity(full),
    metadata: { deal: fullDeal.reference, owner: personName(fullDeal.owner) || 'Unassigned' },
  });
  await activityService.log(ctx, {
    action: activityActions.DEAL_CREATED,
    description: `opened deal ${fullDeal.reference} from lead ${full.reference}`,
    entity: dealService.dealEntity(fullDeal),
    metadata: { stage: fullDeal.stage, owner: personName(fullDeal.owner) || 'Unassigned', from: full.reference },
  });
  await dealService.notifyOwner(fullDeal, ctx, null);
  return { lead: full.toJSON(), deal: fullDeal.toJSON() };
};

/* ----------------------------------------------------------------------------
 * CSV import and newsletter sign-ups
 * ------------------------------------------------------------------------- */

const MAX_IMPORT_ROWS = 1000;
const brandFrom = (value) => {
  const v = String(value || '').trim().toLowerCase();
  if (!v) return null;
  return brands.find((b) => b.value === v || b.label.toLowerCase() === v)?.value || null;
};

/** Open lead that already has this person on it (or null). */
const openLeadFor = (contactId, transaction) =>
  LeadContact.findOne({
    where: { contactId },
    include: [{ model: Lead, as: 'lead', where: { status: { [Op.in]: OPEN_LEAD_STATUSES } }, attributes: ['id', 'number'] }],
    transaction,
  });

/** One new lead for an existing contact (inside `transaction`). */
const insertLead = async (contactId, fields, ctx, transaction) => {
  const lead = await Lead.create(
    { status: 'new', source: 'manual', ...fields, contactId, createdById: ctx.actor?.id ?? null },
    { transaction }
  );
  await setCustomers(lead, [contactId], transaction);
  return lead;
};

/**
 * Rows from a CSV the CRM has already parsed: [{ firstName, lastName, email, phone, organizationName,
 * jobTitle, brand, interest, notes }]. Each row becomes a lead for that person (matched by email,
 * otherwise created). Rows without a name and an email or phone, repeats of an email earlier in the
 * batch, and people who already have an open lead are skipped and reported. defaults: { source, brand, ownerId }.
 *
 * Done in bulk (a handful of queries per batch, not per row): the CRM sends big files in batches
 * of a few hundred rows and shows progress between them. `offset` numbers the rows of a later
 * batch so reports point at the right row of the file.
 * Returns { total, created, skipped: [{ row, reason }] } (row = 1-based data row of the file).
 */
const importLeads = async ({ rows = [], source = 'import', brand: defaultBrand = null, ownerId = null, offset = 0 }, ctx = {}) => {
  if (rows.length > MAX_IMPORT_ROWS) throw new ApiError(httpStatus.BAD_REQUEST, `Import up to ${MAX_IMPORT_ROWS} rows at a time`);
  await resolveOwner(ownerId);
  const skipped = [];
  const skip = (i, reason) => skipped.push({ row: offset + i + 1, reason });

  // 1. clean and check every row; the same email twice in the batch → keep the first
  const firstRowOf = new Map();
  const people = [];
  rows.forEach((raw, i) => {
    const row = normalize(raw);
    const email = row.email?.trim().toLowerCase() || null;
    const firstName = row.firstName?.trim() || (email ? email.split('@')[0] : null);
    if (!firstName || (!email && !row.phone)) return skip(i, 'Needs a name and an email or phone');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return skip(i, `"${email}" is not a valid email`);
    if (email && firstRowOf.has(email)) return skip(i, `Same email as row ${offset + firstRowOf.get(email) + 1}`);
    if (email) firstRowOf.set(email, i);
    return people.push({
      i,
      email,
      firstName: firstName.slice(0, 100),
      lastName: row.lastName?.slice(0, 100) || null,
      phone: row.phone?.slice(0, 30) || null,
      jobTitle: row.jobTitle?.slice(0, 100) || null,
      organizationName: row.organizationName?.trim().slice(0, 200) || null,
      brand: brandFrom(row.brand) || defaultBrand || null,
      interest: row.interest?.slice(0, 200) || null,
      notes: row.notes || null,
    });
  });

  let created = 0;
  if (people.length) {
    created = await sequelize.transaction(async (transaction) => {
      // 2. organizations by name (case-insensitive), creating the missing ones
      const orgNames = [...new Set(people.map((p) => p.organizationName).filter(Boolean))];
      const orgs = new Map();
      if (orgNames.length) {
        const found = await Organization.findAll({
          where: sqlWhere(fn('lower', col('name')), { [Op.in]: orgNames.map((n) => n.toLowerCase()) }),
          transaction,
        });
        found.forEach((o) => orgs.set(o.name.toLowerCase(), o.id));
        const missing = [...new Map(orgNames.filter((n) => !orgs.has(n.toLowerCase())).map((n) => [n.toLowerCase(), n])).values()];
        if (missing.length) {
          const made = await Organization.bulkCreate(
            missing.map((name) => ({ name, createdById: ctx.actor?.id ?? null })),
            { transaction, returning: true }
          );
          made.forEach((o) => orgs.set(o.name.toLowerCase(), o.id));
        }
      }
      const orgId = (p) => (p.organizationName ? orgs.get(p.organizationName.toLowerCase()) : null);

      // 3. existing customers by email (blanks filled in, never overwritten), new ones created
      const emails = people.map((p) => p.email).filter(Boolean);
      const existing = new Map(
        (emails.length ? await Contact.findAll({ where: { email: { [Op.in]: emails } }, transaction }) : []).map((c) => [c.email, c])
      );
      for (const p of people) {
        const c = p.email && existing.get(p.email);
        if (!c) continue;
        ['lastName', 'phone', 'jobTitle'].forEach((k) => {
          if (p[k] && !c[k]) c[k] = p[k];
        });
        if (!c.organizationId && orgId(p)) c.organizationId = orgId(p);
        if (c.changed()) await c.save({ transaction });
      }
      const fresh = people.filter((p) => !(p.email && existing.has(p.email)));
      if (fresh.length) {
        const made = await Contact.bulkCreate(
          fresh.map((p) => ({
            firstName: p.firstName,
            lastName: p.lastName,
            email: p.email,
            phone: p.phone,
            jobTitle: p.jobTitle,
            organizationId: orgId(p),
            source: 'manual',
            createdById: ctx.actor?.id ?? null,
          })),
          { transaction, returning: true }
        );
        fresh.forEach((p, k) => {
          p.contactId = made[k].id;
        });
      }
      people.forEach((p) => {
        if (!p.contactId) p.contactId = existing.get(p.email).id;
      });

      // 4. people who already have an open lead are skipped
      const open = await LeadContact.findAll({
        where: { contactId: { [Op.in]: people.map((p) => p.contactId) } },
        include: [{ model: Lead, as: 'lead', where: { status: { [Op.in]: OPEN_LEAD_STATUSES } }, attributes: ['id', 'number'] }],
        transaction,
      });
      const openRef = new Map(open.map((lc) => [lc.contactId, lc.lead.reference]));
      const toCreate = people.filter((p) => {
        if (!openRef.has(p.contactId)) return true;
        skip(p.i, `Already on open lead ${openRef.get(p.contactId)}`);
        return false;
      });

      // 5. the leads and their customer rows
      if (!toCreate.length) return 0;
      const leads = await Lead.bulkCreate(
        toCreate.map((p) => ({
          contactId: p.contactId,
          status: 'new',
          source,
          brand: p.brand,
          interest: p.interest,
          notes: p.notes,
          ownerId,
          createdById: ctx.actor?.id ?? null,
        })),
        { transaction, returning: true }
      );
      await LeadContact.bulkCreate(
        leads.map((l) => ({ leadId: l.id, contactId: l.contactId, position: 0 })),
        { transaction }
      );
      return leads.length;
    });
  }
  skipped.sort((a, b) => a.row - b.row);
  if (created) {
    await activityService.log(ctx, {
      action: activityActions.LEADS_IMPORTED,
      description: `imported ${created} ${created === 1 ? 'lead' : 'leads'} from a CSV file`,
      metadata: { rows: rows.length, created, skipped: skipped.length, source },
    });
  }
  return { total: rows.length, created, skipped };
};

/**
 * Website newsletter sign-up → a lead (source newsletter, unassigned) unless the person already
 * has an open lead or is on an open deal. Never fails the sign-up.
 */
const fromNewsletter = async ({ email, firstName }) => {
  try {
    const ctx = { actorLabel: 'Website' };
    const lead = await sequelize.transaction(async (transaction) => {
      const contact = await contactService.findOrCreateContact({ email, firstName: firstName || email.split('@')[0] }, ctx, {
        source: 'website',
        transaction,
      });
      if (await openLeadFor(contact.id, transaction)) return null;
      const [[{ onDeal }]] = await sequelize.query(
        `SELECT EXISTS (SELECT 1 FROM deal_contacts dc JOIN deals d ON d.id = dc.deal_id
                         WHERE dc.contact_id = :id AND d.stage IN (:open)) AS "onDeal"`,
        { replacements: { id: contact.id, open: OPEN_DEAL_STAGES }, transaction }
      );
      if (onDeal) return null;
      return insertLead(contact.id, { source: 'newsletter', interest: 'Newsletter sign-up' }, ctx, transaction);
    });
    if (lead) {
      const full = await loadLead(lead.id);
      await activityService.log(ctx, {
        action: activityActions.LEAD_CREATED,
        description: `added lead ${full.reference} from a newsletter sign-up`,
        entity: leadEntity(full),
        metadata: { source: 'newsletter' },
      });
      await notificationService.notify({
        to: { permission: 'leads:update' },
        type: 'lead.new',
        title: `New lead ${full.reference} from the newsletter`,
        body: [personName(full.contact), full.contact?.email].filter(Boolean).join(' · '),
        link: `/leads?lead=${full.id}`,
        entity: { type: 'lead', id: full.id },
        actorName: 'Website',
      });
    }
    return lead;
  } catch (err) {
    logger.error(`Leads: could not add a lead for a newsletter sign-up: ${err.message}`);
    return null;
  }
};

const deleteLead = async (id, ctx = {}) => {
  const lead = await getLeadOrFail(id);
  const entity = leadEntity(lead);
  await sequelize.transaction(async (transaction) => {
    await Deal.update({ leadId: null }, { where: { leadId: lead.id }, transaction });
    await lead.destroy({ transaction });
  });
  await activityService.log(ctx, { action: activityActions.LEAD_DELETED, description: `deleted lead ${lead.reference}`, entity });
};

/** Delete several leads at once (multi-select). Deals they were sent to stay. Returns { deleted }. */
const deleteLeads = async (ids, ctx = {}) => {
  const leads = await Lead.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['id', 'number'] });
  if (!leads.length) return { deleted: 0 };
  await sequelize.transaction(async (transaction) => {
    const found = leads.map((l) => l.id);
    await Deal.update({ leadId: null }, { where: { leadId: { [Op.in]: found } }, transaction });
    await Lead.destroy({ where: { id: { [Op.in]: found } }, transaction });
  });
  await activityService.log(ctx, {
    action: activityActions.LEAD_DELETED,
    description: `deleted ${leads.length} ${leads.length === 1 ? 'lead' : 'leads'}`,
    metadata: { leads: leads.map((l) => l.reference).join(', ') },
  });
  return { deleted: leads.length };
};

module.exports = {
  deleteLeads,
  getLeadById,
  queryLeads,
  getLeadStats,
  createLead,
  updateLead,
  convertLead,
  deleteLead,
  importLeads,
  fromNewsletter,
};

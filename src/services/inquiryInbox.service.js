const { Op } = require('sequelize');
const { status: httpStatus } = require('http-status');
const { InquiryInbox, InquiryInboxMember, Inquiry, User, Role, sequelize } = require('../models');
const ApiError = require('../utils/ApiError');
const config = require('../config/config');
const { slugify, personName } = require('../utils/records');
const { hasPermission } = require('../config/permissions');
const { activityActions, entityTypes } = require('../config/activity');
const { OPEN_INQUIRY_STATUSES } = require('../config/enums');
const activityService = require('./activity.service');
const { assertAssignable, userSummaryAttributes } = require('./staff.service');
const cache = require('./cache.service');

/** Members must be able to work on inquiries. */
const MEMBER_PERMISSION = 'inquiries:update';

const membersInclude = { model: User, as: 'members', attributes: userSummaryAttributes, through: { attributes: [] } };
const inboxEntity = (b) => ({ type: entityTypes.INBOX, id: b.id, label: b.name });

const getInboxOrFail = async (idOrKey, { includeMembers = false, transaction } = {}) => {
  const where = /^[0-9a-f-]{36}$/i.test(idOrKey) ? { id: idOrKey } : { key: idOrKey };
  const inbox = await InquiryInbox.findOne({ where, ...(includeMembers && { include: [membersInclude] }), transaction });
  if (!inbox) throw new ApiError(httpStatus.NOT_FOUND, 'Inbox not found');
  return inbox;
};

/**
 * Every inbox with its team and live counts:
 * open, new, unassigned, mine, followUpDue (open with a follow-up date in the past), urgent.
 */
const listInboxes = async (actor, { includeInactive = false } = {}) => {
  const inboxes = await InquiryInbox.findAll({
    where: includeInactive ? {} : { isActive: true },
    include: [membersInclude],
    order: [
      ['sortOrder', 'ASC'],
      ['createdAt', 'ASC'],
    ],
  });
  const rows = await sequelize.query(
    `SELECT inbox_id,
            COUNT(*) FILTER (WHERE status IN (:open))::int                                    AS open,
            COUNT(*) FILTER (WHERE status = 'new')::int                                        AS "new",
            COUNT(*) FILTER (WHERE status IN (:open) AND assignee_id IS NULL)::int             AS unassigned,
            COUNT(*) FILTER (WHERE status IN (:open) AND assignee_id = :me)::int               AS mine,
            COUNT(*) FILTER (WHERE status IN (:open) AND follow_up_at <= now())::int           AS follow_up_due,
            COUNT(*) FILTER (WHERE status IN (:open) AND priority IN ('urgent', 'high'))::int  AS urgent
       FROM inquiries GROUP BY inbox_id`,
    {
      replacements: { open: OPEN_INQUIRY_STATUSES, me: actor?.id ?? '00000000-0000-0000-0000-000000000000' },
      type: sequelize.QueryTypes.SELECT,
    }
  );
  const counts = Object.fromEntries(rows.map((r) => [r.inbox_id, r]));
  return inboxes.map((inbox) => {
    const c = counts[inbox.id] || {};
    return {
      ...inbox.toJSON(),
      receivesEmail: inbox.key === config.inboundEmail.inbox,
      counts: {
        open: c.open || 0,
        new: c.new || 0,
        unassigned: c.unassigned || 0,
        mine: c.mine || 0,
        followUpDue: c.follow_up_due || 0,
        urgent: c.urgent || 0,
      },
    };
  });
};

/** Email webhook status for the inbox settings screen (never exposes the secret). */
/** Where received email lands and where replies go (the IMAP part is added by the controller). */
const inboundEmailStatus = () => ({
  inbox: config.inboundEmail.inbox,
  replyAddress: config.inboundEmail.address || null,
});

/* ----------------------------------------------------------------------------
 * Round-robin assignment
 * ------------------------------------------------------------------------- */

/**
 * Next team member for a new inquiry, or null (auto-assign off / no eligible member).
 * The inbox row is locked so two inquiries arriving together don't go to the same person.
 */
const pickNextAssignee = async (inboxId, transaction) => {
  const inbox = await InquiryInbox.findByPk(inboxId, {
    transaction,
    lock: transaction ? transaction.LOCK.UPDATE : undefined,
  });
  if (!inbox?.autoAssign) return null;
  const members = await User.findAll({
    attributes: ['id'],
    where: { isActive: true },
    include: [
      { model: InquiryInbox, as: 'inquiryInboxes', where: { id: inboxId }, attributes: [], through: { attributes: [] } },
      { model: Role, as: 'role', attributes: ['permissions'] },
    ],
    order: [['id', 'ASC']],
    transaction,
  });
  const eligible = members.filter((m) => hasPermission(m.role?.permissions, MEMBER_PERMISSION)).map((m) => m.id);
  if (!eligible.length) return null;
  const last = eligible.indexOf(inbox.lastAssignedUserId);
  const next = eligible[(last + 1) % eligible.length];
  await inbox.update({ lastAssignedUserId: next }, { transaction });
  return next;
};

/* ----------------------------------------------------------------------------
 * Settings (inquiries:manage)
 * ------------------------------------------------------------------------- */

const SETTINGS = ['name', 'description', 'icon', 'color', 'isPublic', 'autoAssign', 'createsDeals', 'isActive'];

const setMembers = async (inbox, memberIds, transaction) => {
  const unique = [...new Set(memberIds)];
  for (const userId of unique) await assertAssignable(userId, MEMBER_PERMISSION, 'inquiries');
  await InquiryInboxMember.destroy({
    where: { inboxId: inbox.id, userId: { [Op.notIn]: unique.length ? unique : ['00000000-0000-0000-0000-000000000000'] } },
    transaction,
  });
  const existing = (await InquiryInboxMember.findAll({ where: { inboxId: inbox.id }, transaction })).map((m) => m.userId);
  const added = unique.filter((id) => !existing.includes(id));
  if (added.length)
    await InquiryInboxMember.bulkCreate(
      added.map((userId) => ({ inboxId: inbox.id, userId })),
      { transaction }
    );
};

const memberNames = async (inboxId) => {
  const inbox = await getInboxOrFail(inboxId, { includeMembers: true });
  return inbox.members.map(personName).sort().join(', ');
};

const createInbox = async ({ memberIds = [], ...body }, ctx = {}) => {
  const base = slugify(body.name).slice(0, 40);
  if (!base) throw new ApiError(httpStatus.BAD_REQUEST, 'The name must contain letters or numbers');
  let key = base;
  for (let n = 2; await InquiryInbox.findOne({ where: { key }, attributes: ['id'] }); n += 1)
    key = `${base}-${n}`.slice(0, 40);
  const last = await InquiryInbox.max('sortOrder');
  const inbox = await sequelize.transaction(async (transaction) => {
    const created = await InquiryInbox.create(
      { ...body, key, sortOrder: (Number.isFinite(last) ? last : -1) + 1 },
      { transaction }
    );
    await setMembers(created, memberIds, transaction);
    return created;
  });
  await activityService.log(ctx, {
    action: activityActions.INBOX_CREATED,
    description: `created the ${inbox.name} inquiry inbox`,
    entity: inboxEntity(inbox),
  });
  return getInboxOrFail(inbox.id, { includeMembers: true });
};

const updateInbox = async (idOrKey, { memberIds, ...body }, ctx = {}) => {
  const inbox = await getInboxOrFail(idOrKey);
  if (body.isActive === false && inbox.isActive) {
    const open = await Inquiry.count({ where: { inboxId: inbox.id, status: { [Op.in]: OPEN_INQUIRY_STATUSES } } });
    if (open)
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Move or resolve the ${open} open ${open === 1 ? 'inquiry' : 'inquiries'} before archiving this inbox`
      );
  }
  const changes = {};
  SETTINGS.forEach((k) => {
    if (body[k] !== undefined && body[k] !== inbox[k]) {
      changes[k] = [inbox[k], body[k]];
      inbox[k] = body[k];
    }
  });
  const before = memberIds ? await memberNames(inbox.id) : null;
  await sequelize.transaction(async (transaction) => {
    await inbox.save({ transaction });
    if (memberIds) await setMembers(inbox, memberIds, transaction);
  });
  if (memberIds) {
    const after = await memberNames(inbox.id);
    if (after !== before) changes.team = [before || 'nobody', after || 'nobody'];
  }
  if (Object.keys(changes).length) {
    await activityService.log(ctx, {
      action: activityActions.INBOX_UPDATED,
      description: `updated the ${inbox.name} inquiry inbox`,
      entity: inboxEntity(inbox),
      metadata: { changes },
    });
  }
  return getInboxOrFail(inbox.id, { includeMembers: true });
};

/** Inboxes the website form may post to. */
const computePublicInboxes = () =>
  InquiryInbox.findAll({
    where: { isActive: true, isPublic: true },
    attributes: ['key', 'name', 'description'],
    order: [['sortOrder', 'ASC']],
  });

/** The contact form's topic list: reference data, so a long TTL and a single key. */
const listPublicInboxes = cache.cached(() => 'inbox:public', { ttl: 600, tags: ['inboxes'] }, computePublicInboxes);

module.exports = {
  MEMBER_PERMISSION,
  getInboxOrFail,
  listInboxes,
  inboundEmailStatus,
  pickNextAssignee,
  listPublicInboxes,
  // both writes below drop the 'inboxes' tag once they succeed
  ...cache.invalidating(['inboxes'], { createInbox, updateInbox }),
};

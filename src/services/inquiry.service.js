const crypto = require('crypto');
const { Op, fn, col, literal, where: sqlWhere } = require('sequelize');
const { status: httpStatus } = require('http-status');
const { Inquiry, InquiryMessage, InquiryAttachment, InquiryInbox, Contact, User, sequelize } = require('../models');
const ApiError = require('../utils/ApiError');
const config = require('../config/config');
const logger = require('../config/logger');
const { normalize, applyChanges, parseReference, personName } = require('../utils/records');
const { hasPermission } = require('../config/permissions');
const { activityActions, entityTypes } = require('../config/activity');
const { OPEN_INQUIRY_STATUSES, inquiryStatuses } = require('../config/enums');
const activityService = require('./activity.service');
const emailService = require('./email.service');
const notificationService = require('./notification.service');
const contactService = require('./contact.service');
const inboxService = require('./inquiryInbox.service');
const dealService = require('./deal.service');
const { assertAssignable, userSummaryAttributes } = require('./staff.service');
const cache = require('./cache.service');

const contactInclude = {
  model: Contact,
  as: 'contact',
  attributes: ['id', 'firstName', 'lastName', 'email', 'phone', 'jobTitle'],
  include: [contactService.organizationInclude],
};
const assigneeInclude = { model: User, as: 'assignee', attributes: userSummaryAttributes };
const inboxInclude = { model: InquiryInbox, as: 'inbox', attributes: ['id', 'key', 'name', 'icon', 'color'] };
const authorInclude = { model: User, as: 'author', attributes: userSummaryAttributes };

const DETAIL_FIELDS = ['subject', 'priority', 'brand', 'productName', 'orderNumber', 'followUpAt'];
const statusLabel = (value) => inquiryStatuses.find((s) => s.value === value)?.label || value;
const inquiryEntity = (q) => ({ type: entityTypes.INQUIRY, id: q.id, label: `${q.reference} · ${q.subject}` });
const priorityRank = literal(
  `CASE "Inquiry"."priority" WHEN 'urgent' THEN 3 WHEN 'high' THEN 2 WHEN 'normal' THEN 1 ELSE 0 END`
);
const isClosed = (status) => ['resolved', 'closed', 'spam'].includes(status);

/** Our own mailbox addresses: never copied on replies or kept as participants. */
const ownAddresses = () =>
  new Set([config.inboundEmail.address, config.imap.user].filter(Boolean).map((a) => a.toLowerCase()));

/** Lower-case, de-duplicated addresses without ours and without `exclude` (e.g. the customer). */
const cleanAddresses = (list = [], exclude = []) => {
  const skip = new Set([...ownAddresses(), ...exclude.filter(Boolean).map((a) => a.toLowerCase())]);
  return [...new Set((list || []).map((a) => String(a).trim().toLowerCase()).filter(Boolean))].filter((a) => !skip.has(a));
};

const orNull = (list) => (list.length ? list : null);

/** Message-ID for an outgoing reply, so the customer's answer threads back here. */
const newMessageId = () => {
  const host = (config.inboundEmail.address.split('@')[1] || 'airguard-crm.local').toLowerCase();
  return `<inq.${crypto.randomUUID()}@${host}>`;
};

/* ----------------------------------------------------------------------------
 * Queries
 * ------------------------------------------------------------------------- */

const getInquiryOrFail = async (id, transaction) => {
  const inquiry = await Inquiry.findByPk(id, { include: [contactInclude, assigneeInclude, inboxInclude], transaction });
  if (!inquiry) throw new ApiError(httpStatus.NOT_FOUND, 'Inquiry not found');
  return inquiry;
};

const MAX_ATTACHMENTS = 20;

/**
 * Store a received email's files on its message. Files over IMAP_ATTACHMENT_MAX_MB (or beyond
 * the first 20) are listed without their content so staff know to open the mailbox.
 */
const saveAttachments = async (inquiryId, messageId, attachments = [], transaction) => {
  if (!attachments.length) return 0;
  const max = config.imap.attachmentMaxBytes;
  const mb = (bytes) => `${Math.round((bytes / 1048576) * 10) / 10} MB`;
  await InquiryAttachment.bulkCreate(
    attachments.map((a, i) => {
      const reason =
        i >= MAX_ATTACHMENTS
          ? `Only the first ${MAX_ATTACHMENTS} files of an email are imported`
          : a.size > max
            ? `Larger than ${mb(max)}: open it in the mailbox`
            : null;
      return {
        inquiryId,
        messageId,
        filename: a.filename,
        mimeType: a.contentType,
        size: a.size,
        data: reason ? null : a.content,
        skippedReason: reason,
      };
    }),
    { transaction }
  );
  return attachments.length;
};

const attachmentsInclude = () => ({
  model: InquiryAttachment,
  as: 'attachments',
  separate: true,
  order: [['createdAt', 'ASC']],
});

/** A stored attachment with its bytes, for downloading. */
const getAttachment = async (inquiryId, attachmentId) => {
  const file = await InquiryAttachment.unscoped().findOne({ where: { id: attachmentId, inquiryId } });
  if (!file) throw new ApiError(httpStatus.NOT_FOUND, 'Attachment not found');
  if (!file.data) throw new ApiError(httpStatus.GONE, file.skippedReason || 'This file was not imported');
  return file;
};

/** Inquiry + conversation (oldest first) + the contact's other inquiries. */
const getInquiryDetails = async (id) => {
  const inquiry = await getInquiryOrFail(id);
  const [messages, otherInquiries] = await Promise.all([
    InquiryMessage.findAll({
      where: { inquiryId: id },
      include: [authorInclude, attachmentsInclude()],
      order: [['createdAt', 'ASC']],
    }),
    Inquiry.findAll({
      where: { contactId: inquiry.contactId, id: { [Op.ne]: id } },
      attributes: ['id', 'number', 'subject', 'status', 'createdAt'],
      include: [inboxInclude],
      order: [['createdAt', 'DESC']],
      limit: 5,
    }),
  ]);
  return { ...inquiry.toJSON(), messages, otherInquiries };
};

/**
 * @param {Object} filter - { inboxId, search, status ('open' = new+open+pending), priority ('urgent,high' ok),
 *   channel, brand, assigneeId (uuid | 'unassigned'), contactId, followUp ('due' | 'scheduled') }
 * sortBy also accepts "priority:desc".
 */
const queryInquiries = async (filter = {}, options = {}) => {
  const where = {};
  if (filter.inboxId) where.inboxId = filter.inboxId;
  if (filter.status === 'open') where.status = { [Op.in]: OPEN_INQUIRY_STATUSES };
  else if (filter.status) where.status = filter.status;
  else where.status = { [Op.ne]: 'spam' }; // spam only when asked for
  if (filter.priority) where.priority = { [Op.in]: filter.priority.split(',') };
  if (filter.channel) where.channel = filter.channel;
  if (filter.brand) where.brand = filter.brand;
  if (filter.contactId) where.contactId = filter.contactId;
  if (filter.assigneeId === 'unassigned') where.assigneeId = null;
  else if (filter.assigneeId) where.assigneeId = filter.assigneeId;
  if (filter.followUp === 'due') {
    where.followUpAt = { [Op.lte]: new Date() };
    if (!filter.status) where.status = { [Op.in]: OPEN_INQUIRY_STATUSES };
  } else if (filter.followUp === 'scheduled') where.followUpAt = { [Op.ne]: null };
  if (filter.search) {
    const term = `%${filter.search}%`;
    const number = parseReference(filter.search, 'INQ');
    where[Op.or] = [
      { subject: { [Op.iLike]: term } },
      { orderNumber: { [Op.iLike]: term } },
      sqlWhere(fn('concat_ws', ' ', col('contact.first_name'), col('contact.last_name')), { [Op.iLike]: term }),
      sqlWhere(col('contact.email'), { [Op.iLike]: term }),
      ...(number ? [{ number }] : []),
    ];
  }

  const include = [contactInclude, assigneeInclude, inboxInclude];
  const sort = options.sortBy || 'lastMessageAt:desc';
  if (sort.startsWith('priority')) {
    const dir = sort.endsWith(':asc') ? 'ASC' : 'DESC';
    const limit = Math.max(parseInt(options.limit, 10) || 10, 1);
    const page = Math.max(parseInt(options.page, 10) || 1, 1);
    const { rows, count } = await Inquiry.findAndCountAll({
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
  // follow-ups: soonest first, inquiries without a date last
  if (sort.startsWith('followUpAt')) {
    const dir = sort.endsWith(':desc') ? 'DESC' : 'ASC';
    const limit = Math.max(parseInt(options.limit, 10) || 10, 1);
    const page = Math.max(parseInt(options.page, 10) || 1, 1);
    const { rows, count } = await Inquiry.findAndCountAll({
      where,
      include,
      distinct: true,
      limit,
      offset: (page - 1) * limit,
      order: [[literal(`"Inquiry"."follow_up_at" ${dir} NULLS LAST`)], ['lastMessageAt', 'DESC']],
    });
    return { results: rows, page, limit, totalPages: Math.ceil(count / limit), totalResults: count };
  }
  return Inquiry.paginate(where, { ...options, sortBy: `${sort},createdAt:desc`, include });
};

/** KPIs for one inbox (or all inboxes when inboxId is empty). */
const computeInquiryStats = async (inboxId, actor) => {
  const scope = inboxId ? { inboxId } : {};
  const open = { [Op.in]: OPEN_INQUIRY_STATUSES };
  const weekAgo = new Date(Date.now() - 7 * 864e5);
  const [byStatus, unassigned, mine, followUpDue, urgent, resolvedWeek, [response]] = await Promise.all([
    Inquiry.findAll({
      where: scope,
      attributes: ['status', [fn('COUNT', col('id')), 'count']],
      group: ['status'],
      raw: true,
    }),
    Inquiry.count({ where: { ...scope, status: open, assigneeId: null } }),
    actor ? Inquiry.count({ where: { ...scope, status: open, assigneeId: actor.id } }) : 0,
    Inquiry.count({ where: { ...scope, status: open, followUpAt: { [Op.lte]: new Date() } } }),
    Inquiry.count({ where: { ...scope, status: open, priority: { [Op.in]: ['urgent', 'high'] } } }),
    Inquiry.count({ where: { ...scope, resolvedAt: { [Op.gte]: weekAgo } } }),
    sequelize.query(
      `SELECT AVG(EXTRACT(EPOCH FROM (first_response_at - created_at)) / 60)::int AS minutes
         FROM inquiries WHERE first_response_at IS NOT NULL AND created_at >= :since ${inboxId ? 'AND inbox_id = :inboxId' : ''}`,
      {
        replacements: { since: new Date(Date.now() - 30 * 864e5), inboxId: inboxId || null },
        type: sequelize.QueryTypes.SELECT,
      }
    ),
  ]);
  const counts = Object.fromEntries(byStatus.map((r) => [r.status, Number(r.count)]));
  return {
    byStatus: counts,
    open: OPEN_INQUIRY_STATUSES.reduce((sum, s) => sum + (counts[s] || 0), 0),
    unassigned,
    mine,
    followUpDue,
    urgent,
    resolvedWeek,
    avgFirstResponseMinutes: response?.minutes ?? null,
  };
};

/* ----------------------------------------------------------------------------
 * Assignment helpers
 * ------------------------------------------------------------------------- */

const addSystemNote = (inquiryId, body, transaction) =>
  InquiryMessage.create({ inquiryId, authorType: 'system', body, isInternal: true }, { transaction });

/** Nobody picked it up automatically: tell the people who hand inquiries out. */
const notifyUnassigned = (inquiry, via) =>
  inquiry.assigneeId
    ? null
    : notificationService.notify({
        to: { permission: 'inquiries:assign' },
        type: 'inquiry.new',
        title: `New ${via === 'email' ? 'email' : 'website'} inquiry ${inquiry.reference}`,
        body: [inquiry.subject, personName(inquiry.contact), inquiry.inbox?.name].filter(Boolean).join(' · '),
        link: `/inquiries/${inquiry.inbox?.key || 'all'}/${inquiry.id}`,
        entity: { type: 'inquiry', id: inquiry.id },
        actorName: via === 'email' ? 'Email' : 'Website',
      });

/** Email the assignee unless they assigned it to themselves. assignedBy null = round-robin. */
const notifyAssignee = (inquiry, ctx, previousId, { auto = false } = {}) => {
  if (!inquiry.assignee || inquiry.assigneeId === previousId || (!auto && inquiry.assigneeId === ctx.actor?.id)) return null;
  return notificationService.assignedToYou(inquiry.assignee.email, {
    kind: 'inquiry',
    record: inquiry,
    assignee: inquiry.assignee,
    assignedBy: auto ? null : ctx.actor,
  });
};

/** Assigning someone else needs inquiries:assign — picking up an unassigned inquiry yourself doesn't. */
const resolveAssignee = async (assigneeId, actor, current = null) => {
  if (assigneeId === undefined || assigneeId === (current ?? null)) return assigneeId;
  const selfClaim = actor && assigneeId === actor.id && !current;
  if (!selfClaim && actor && !hasPermission(actor.permissions, 'inquiries:assign')) {
    throw new ApiError(httpStatus.FORBIDDEN, "You don't have permission to assign inquiries");
  }
  if (assigneeId) await assertAssignable(assigneeId, inboxService.MEMBER_PERMISSION, 'inquiries');
  return assigneeId;
};

const activeInbox = async (key, { publicOnly = false } = {}) => {
  const inbox = await InquiryInbox.findOne({ where: { key, isActive: true, ...(publicOnly && { isPublic: true }) } });
  if (!inbox)
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      publicOnly ? 'Unknown inquiry topic' : 'That inbox does not exist or is archived'
    );
  return inbox;
};

/**
 * Create the inquiry + first customer message in one transaction.
 * assignee: 'auto' (round-robin), a user id, or null.
 */
const insertInquiry = async ({
  inbox,
  contactArgs,
  fields,
  message,
  messageMeta = {},
  attachments = [],
  assignee,
  ctx,
  source,
}) => {
  const now = new Date();
  return sequelize.transaction(async (transaction) => {
    const contact =
      contactArgs.contactId || contactArgs.contact
        ? await contactService.resolveContact(contactArgs, ctx, { source, transaction })
        : await contactService.findOrCreateContact(contactArgs.input, ctx, { source, transaction });
    const assigneeId = assignee === 'auto' ? await inboxService.pickNextAssignee(inbox.id, transaction) : assignee;
    const created = await Inquiry.create(
      {
        ...fields,
        inboxId: inbox.id,
        contactId: contact.id,
        assigneeId,
        status: assigneeId ? 'open' : 'new',
        lastMessageAt: now,
        createdById: ctx.actor?.id ?? null,
      },
      { transaction }
    );
    const first = await InquiryMessage.create(
      { inquiryId: created.id, authorType: 'customer', body: message, channel: fields.channel, ...messageMeta },
      { transaction }
    );
    await saveAttachments(created.id, first.id, attachments, transaction);
    if (assignee === 'auto' && assigneeId) {
      const user = await User.findByPk(assigneeId, { attributes: userSummaryAttributes, transaction });
      await addSystemNote(
        created.id,
        `Assigned to ${personName(user)} automatically (${inbox.name} team rotation)`,
        transaction
      );
    }
    return created;
  });
};

/* ----------------------------------------------------------------------------
 * Creating inquiries
 * ------------------------------------------------------------------------- */

/** Staff log an inquiry (phone call, walk-in, WhatsApp …). assigneeId: 'auto' | uuid | null. */
const createInquiry = async (rawBody, ctx = {}) => {
  const {
    inbox: inboxKey,
    contactId,
    contact: contactInput,
    message,
    notifyCustomer = false,
    assigneeId: wanted = 'auto',
    ...fields
  } = normalize(rawBody);
  const inbox = await activeInbox(inboxKey);
  const assignee = wanted === 'auto' || wanted === undefined ? 'auto' : await resolveAssignee(wanted ?? null, ctx.actor);
  const created = await insertInquiry({
    inbox,
    contactArgs: { contactId, contact: contactInput },
    fields,
    message,
    assignee,
    ctx,
    source: fields.channel === 'phone' ? 'phone' : 'manual',
  });
  const full = await getInquiryOrFail(created.id);
  await activityService.log(ctx, {
    action: activityActions.INQUIRY_CREATED,
    description: `logged inquiry ${full.reference} from ${personName(full.contact)} in ${inbox.name}`,
    entity: inquiryEntity(full),
    metadata: { inbox: inbox.name, channel: full.channel, assignee: personName(full.assignee) },
  });
  if (notifyCustomer) await emailService.send('inquiryReceived', full.contact?.email, { inquiry: full, message });
  await notifyAssignee(full, ctx, null, { auto: assignee === 'auto' });
  return full;
};

/** Website contact form. `inbox` is a public inbox key (defaults to general). */
const submitInquiry = async (rawBody, ctx = {}) => {
  const {
    inbox: inboxKey = 'general',
    firstName,
    lastName,
    email,
    phone,
    organization,
    message,
    ...fields
  } = normalize(rawBody);
  const inbox = await activeInbox(inboxKey || 'general', { publicOnly: true });
  const created = await insertInquiry({
    inbox,
    contactArgs: { input: { firstName, lastName, email, phone, organizationName: organization } },
    fields: { ...fields, channel: 'web', priority: 'normal' },
    message,
    assignee: 'auto',
    ctx,
    source: 'website',
  });
  const full = await getInquiryOrFail(created.id);
  await activityService.log(ctx, {
    action: activityActions.INQUIRY_RECEIVED,
    actorLabel: 'Website',
    description: `received inquiry ${full.reference} from ${personName(full.contact)} in ${inbox.name}`,
    entity: inquiryEntity(full),
  });
  await emailService.send('inquiryReceived', full.contact?.email, { inquiry: full, message });
  await notifyAssignee(full, ctx, null, { auto: true });
  await notifyUnassigned(full, 'website');
  // sales inboxes open a deal (or add to the customer's open one); never fails the form
  await dealService.fromWebsiteInquiry(full);
  return full;
};

/**
 * Inbound email (webhook). A reply to one of our emails — matched by In-Reply-To/References
 * or "[INQ-0042]" in the subject — is added to that inquiry and reopens it. Anything else
 * becomes a new inquiry in the email inbox. Re-delivered messages (same Message-ID) are ignored.
 * Returns { inquiry, created, duplicate }.
 */
const receiveEmail = async (email, ctx = {}) => {
  if (!email.fromEmail) throw new ApiError(httpStatus.BAD_REQUEST, 'The email has no sender address');
  const body = email.text || '(empty message)';

  if (email.messageId) {
    const seen = await InquiryMessage.findOne({
      where: { emailMessageId: email.messageId },
      attributes: ['id', 'inquiryId'],
    });
    if (seen) {
      // imported before attachments were supported (or marked unread again): add the files it's missing
      if (email.attachments?.length && !(await InquiryAttachment.count({ where: { messageId: seen.id } }))) {
        await saveAttachments(seen.inquiryId, seen.id, email.attachments);
      }
      return { inquiry: await getInquiryOrFail(seen.inquiryId), created: false, duplicate: true };
    }
  }

  // threading
  const threadIds = [email.inReplyTo, ...email.references].filter(Boolean);
  let existing = null;
  if (threadIds.length) {
    const parent = await InquiryMessage.findOne({
      where: { emailMessageId: { [Op.in]: threadIds } },
      attributes: ['inquiryId'],
      order: [['createdAt', 'DESC']],
    });
    if (parent) existing = await getInquiryOrFail(parent.inquiryId);
  }
  if (!existing) {
    const number = Number(email.subject.match(/\[INQ-0*(\d{1,9})\]/i)?.[1]);
    if (number) {
      const byRef = await Inquiry.findOne({ where: { number }, include: [contactInclude] });
      // only when it comes from the same customer, so a forwarded email can't hijack a thread
      if (byRef && byRef.contact?.email?.toLowerCase() === email.fromEmail) existing = await getInquiryOrFail(byRef.id);
    }
  }

  if (existing) {
    const from = existing.status;
    await sequelize.transaction(async (transaction) => {
      const message = await InquiryMessage.create(
        {
          inquiryId: existing.id,
          authorType: 'customer',
          body,
          channel: 'email',
          emailMessageId: email.messageId,
          emailFrom: email.fromEmail,
          emailCc: orNull(cleanAddresses(email.cc, [email.fromEmail])),
        },
        { transaction }
      );
      await saveAttachments(existing.id, message.id, email.attachments, transaction);
      existing.lastMessageAt = new Date();
      if (from !== 'spam' && from !== 'open' && from !== 'new') {
        existing.status = 'open';
        existing.resolvedAt = null;
      }
      await existing.save({ transaction });
      if (existing.status !== from) await addSystemNote(existing.id, `Reopened: the customer replied by email`, transaction);
    });
    await activityService.log(ctx, {
      action: activityActions.INQUIRY_REPLIED,
      actorLabel: 'Email',
      description: `received an email reply on ${existing.reference}`,
      entity: inquiryEntity(existing),
      metadata: existing.status !== from ? { changes: { status: [from, existing.status] } } : undefined,
    });
    const updated = await getInquiryOrFail(existing.id);
    if (!email.autoSubmitted) {
      await notificationService.notify({
        to: updated.assigneeId || { permission: 'inquiries:assign' },
        type: 'inquiry.reply',
        title: `${personName(updated.contact) || email.fromEmail} replied on ${updated.reference}`,
        body: [updated.subject, updated.status !== from ? 'reopened' : null].filter(Boolean).join(' · '),
        link: `/inquiries/${updated.inbox?.key || 'all'}/${updated.id}`,
        entity: { type: 'inquiry', id: updated.id },
        actorName: 'Customer',
      });
    }
    return { inquiry: updated, created: false, duplicate: false };
  }

  const inbox = await activeInbox(config.inboundEmail.inbox);
  const [first, ...rest] = (email.fromName || email.fromEmail.split('@')[0]).trim().split(/\s+/);
  const created = await insertInquiry({
    inbox,
    contactArgs: {
      input: { firstName: first.slice(0, 100), lastName: rest.join(' ').slice(0, 100) || null, email: email.fromEmail },
    },
    fields: { subject: email.subject, channel: 'email', priority: 'normal' },
    message: body,
    messageMeta: {
      emailMessageId: email.messageId,
      emailFrom: email.fromEmail,
      emailCc: orNull(cleanAddresses(email.cc, [email.fromEmail])),
    },
    attachments: email.attachments,
    assignee: 'auto',
    ctx,
    source: 'email',
  });
  const full = await getInquiryOrFail(created.id);
  await activityService.log(ctx, {
    action: activityActions.INQUIRY_RECEIVED,
    actorLabel: 'Email',
    description: `received inquiry ${full.reference} by email from ${email.fromEmail}`,
    entity: inquiryEntity(full),
  });
  await notifyAssignee(full, ctx, null, { auto: true });
  if (!email.autoSubmitted) await notifyUnassigned(full, 'email');
  if (email.autoSubmitted) logger.info(`inbound email ${email.messageId} is an auto-reply; stored as ${full.reference}`);
  return { inquiry: full, created: true, duplicate: false };
};

/* ----------------------------------------------------------------------------
 * Updating
 * ------------------------------------------------------------------------- */

const updateInquiry = async (id, rawBody, ctx = {}) => {
  const { inbox: inboxKey, ...body } = normalize(rawBody);
  const inquiry = await getInquiryOrFail(id);
  const changes = applyChanges(inquiry, body, DETAIL_FIELDS);
  let moved = null;
  if (inboxKey && inboxKey !== inquiry.inbox.key) {
    const target = await activeInbox(inboxKey);
    moved = [inquiry.inbox.name, target.name];
    inquiry.inboxId = target.id;
  }
  if (!Object.keys(changes).length && !moved) return getInquiryDetails(id);
  await sequelize.transaction(async (transaction) => {
    await inquiry.save({ transaction });
    if (moved)
      await addSystemNote(
        inquiry.id,
        `${personName(ctx.actor) || 'System'} moved this from ${moved[0]} to ${moved[1]}`,
        transaction
      );
    if (changes.followUpAt) {
      const when = changes.followUpAt[1];
      await addSystemNote(
        inquiry.id,
        when
          ? `${personName(ctx.actor) || 'System'} set a follow-up for ${new Date(when).toISOString()}`
          : `${personName(ctx.actor) || 'System'} cleared the follow-up`,
        transaction
      );
    }
  });
  if (moved) {
    await activityService.log(ctx, {
      action: activityActions.INQUIRY_MOVED,
      description: `moved ${inquiry.reference} to ${moved[1]}`,
      entity: inquiryEntity(inquiry),
      metadata: { changes: { inbox: moved } },
    });
  }
  if (Object.keys(changes).length) {
    await activityService.log(ctx, {
      action: activityActions.INQUIRY_UPDATED,
      description: `updated inquiry ${inquiry.reference}`,
      entity: inquiryEntity(inquiry),
      metadata: { changes },
    });
  }
  return getInquiryDetails(id);
};

const applyStatus = (inquiry, status) => {
  inquiry.status = status;
  if (isClosed(status)) {
    inquiry.resolvedAt = inquiry.resolvedAt || new Date();
    inquiry.followUpAt = null; // nothing left to follow up
  } else inquiry.resolvedAt = null;
};

const setInquiryStatus = async (id, status, ctx = {}) => {
  const inquiry = await getInquiryOrFail(id);
  if (inquiry.status === status) return getInquiryDetails(id);
  const from = inquiry.status;
  await sequelize.transaction(async (transaction) => {
    applyStatus(inquiry, status);
    await inquiry.save({ transaction });
    await addSystemNote(
      inquiry.id,
      `${personName(ctx.actor) || 'System'} changed the status from ${statusLabel(from)} to ${statusLabel(status)}`,
      transaction
    );
  });
  await activityService.log(ctx, {
    action: activityActions.INQUIRY_STATUS_CHANGED,
    description: `marked inquiry ${inquiry.reference} as ${statusLabel(status).toLowerCase()}`,
    entity: inquiryEntity(inquiry),
    metadata: { changes: { status: [from, status] } },
  });
  return getInquiryDetails(id);
};

const assignInquiry = async (id, assigneeId, ctx = {}) => {
  const inquiry = await getInquiryOrFail(id);
  const resolved = await resolveAssignee(assigneeId, ctx.actor, inquiry.assigneeId);
  if (resolved === inquiry.assigneeId) return getInquiryDetails(id);
  const before = personName(inquiry.assignee);
  const previousId = inquiry.assigneeId;
  await sequelize.transaction(async (transaction) => {
    inquiry.assigneeId = resolved;
    if (resolved && inquiry.status === 'new') inquiry.status = 'open';
    await inquiry.save({ transaction });
    const assignee = resolved ? await User.findByPk(resolved, { attributes: userSummaryAttributes, transaction }) : null;
    const who = personName(ctx.actor) || 'System';
    await addSystemNote(
      inquiry.id,
      assignee
        ? assignee.id === ctx.actor?.id
          ? `${who} took this inquiry`
          : `${who} assigned this inquiry to ${personName(assignee)}`
        : `${who} unassigned this inquiry`,
      transaction
    );
  });
  const full = await getInquiryOrFail(id);
  await activityService.log(ctx, {
    action: activityActions.INQUIRY_ASSIGNED,
    description: full.assignee
      ? `assigned inquiry ${full.reference} to ${personName(full.assignee)}`
      : `unassigned inquiry ${full.reference}`,
    entity: inquiryEntity(full),
    metadata: { changes: { assignee: [before, personName(full.assignee)] } },
  });
  await notifyAssignee(full, ctx, previousId);
  return getInquiryDetails(id);
};

/**
 * Add to the conversation.
 *   reply    — emailed to the customer (status → waiting on customer)
 *   note     — internal, never shown to the customer
 *   customer — log what the customer said by phone/WhatsApp (status → open)
 * `status` overrides the status the inquiry moves to; `followUpAt` (or null) sets the next follow-up.
 */
const addMessage = async (id, { body, kind = 'reply', status, followUpAt, cc: ccInput, bcc: bccInput }, ctx = {}) => {
  const inquiry = await getInquiryOrFail(id);
  const now = new Date();
  const from = inquiry.status;
  let nextStatus = status;
  if (!nextStatus && kind === 'reply' && ['new', 'open'].includes(inquiry.status)) nextStatus = 'pending';
  if (!nextStatus && kind === 'customer') nextStatus = 'open';
  if (!nextStatus && kind === 'note' && inquiry.status === 'new') nextStatus = 'open';

  // the previous email in the thread, for In-Reply-To / References
  const lastEmail =
    kind === 'reply'
      ? await InquiryMessage.findOne({
          where: { inquiryId: id, emailMessageId: { [Op.ne]: null } },
          order: [['createdAt', 'DESC']],
        })
      : null;
  const to = inquiry.contact?.email;
  const messageId = kind === 'reply' && to ? newMessageId() : null;
  // copies only go with an emailed reply; the customer is always "To", and nobody is in both Cc and Bcc
  const cc = kind === 'reply' && to ? cleanAddresses(ccInput, [to]) : [];
  const bcc = kind === 'reply' && to ? cleanAddresses(bccInput, [to, ...cc]) : [];

  await sequelize.transaction(async (transaction) => {
    await InquiryMessage.create(
      {
        inquiryId: inquiry.id,
        authorType: kind === 'customer' ? 'customer' : 'staff',
        authorId: kind === 'customer' ? null : (ctx.actor?.id ?? null),
        body,
        isInternal: kind === 'note',
        channel: kind === 'reply' ? (to ? 'email' : null) : null,
        emailMessageId: messageId,
        emailCc: cc.length ? cc : null,
        emailBcc: bcc.length ? bcc : null,
      },
      { transaction }
    );
    if (kind !== 'note') inquiry.lastMessageAt = now;
    if (kind === 'reply' && !inquiry.firstResponseAt) inquiry.firstResponseAt = now;
    if (nextStatus && nextStatus !== inquiry.status) applyStatus(inquiry, nextStatus);
    if (followUpAt !== undefined && !isClosed(inquiry.status)) inquiry.followUpAt = followUpAt;
    await inquiry.save({ transaction });
  });

  await activityService.log(ctx, {
    action: kind === 'note' ? activityActions.INQUIRY_NOTE_ADDED : activityActions.INQUIRY_REPLIED,
    description:
      kind === 'note'
        ? `added an internal note to ${inquiry.reference}`
        : kind === 'customer'
          ? `logged a customer message on ${inquiry.reference}`
          : `replied to ${inquiry.reference}`,
    entity: inquiryEntity(inquiry),
    metadata:
      inquiry.status !== from || cc.length || bcc.length
        ? {
            ...(inquiry.status !== from && { changes: { status: [from, inquiry.status] } }),
            ...(cc.length && { cc }),
            ...(bcc.length && { bcc }),
          }
        : undefined,
  });

  let email = null;
  if (kind === 'reply') {
    const sent = to
      ? await emailService.send(
          'inquiryReply',
          to,
          {
            inquiry,
            body,
            author: ctx.actor,
            canReply: !!(config.imap.user && config.imap.password && config.inboundEmail.address),
          },
          {
            messageId,
            cc,
            bcc,
            ...(config.inboundEmail.address && { replyTo: config.inboundEmail.address }),
            ...(lastEmail && { inReplyTo: lastEmail.emailMessageId, references: [lastEmail.emailMessageId] }),
          }
        )
      : false;
    email = { to: to || null, cc, bcc, sent };
  }
  return { ...(await getInquiryDetails(id)), email };
};

const deleteInquiry = async (id, ctx = {}) => {
  const inquiry = await getInquiryOrFail(id);
  const entity = inquiryEntity(inquiry);
  await inquiry.destroy();
  await activityService.log(ctx, {
    action: activityActions.INQUIRY_DELETED,
    description: `deleted inquiry ${inquiry.reference}`,
    entity,
  });
};

/** Stats are 7 aggregate queries; cache them per inbox and per actor ("mine" is actor-specific). */
const getInquiryStats = cache.cached(
  (inboxId, actor) => `inquiry:stats:${inboxId || 'all'}:${actor?.id || 'anon'}`,
  { tags: ['inquiries'] },
  computeInquiryStats
);

module.exports = {
  getInquiryDetails,
  getAttachment,
  queryInquiries,
  getInquiryStats,
  // every write below drops the 'inquiries' tag once it succeeds
  ...cache.invalidating(['inquiries'], {
    createInquiry,
    submitInquiry,
    receiveEmail,
    updateInquiry,
    setInquiryStatus,
    assignInquiry,
    addMessage,
    deleteInquiry,
  }),
};

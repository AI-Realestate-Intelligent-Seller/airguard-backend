const { Op } = require('sequelize');
const { status: httpStatus } = require('http-status');
const { Proposal, ProposalFile, Deal, Contact, User, sequelize } = require('../models');
const ApiError = require('../utils/ApiError');
const config = require('../config/config');
const logger = require('../config/logger');
const { normalize } = require('../utils/records');
const { activityActions } = require('../config/activity');
const { OPEN_DEAL_STAGES } = require('../config/enums');
const activityService = require('./activity.service');
const emailService = require('./email.service');
const dealService = require('./deal.service');
const notificationService = require('./notification.service');
const { userSummaryAttributes } = require('./staff.service');

/**
 * Proposals on deals. The team writes a message, picks which of the deal's customers get it,
 * optionally lists the deal's products and prices, attaches files, then sends now or schedules
 * a date and time. Scheduled ones go out from sendDueProposals(): a timer on a long-running
 * server (PROPOSAL_CHECK_SECONDS) or a cron calling POST /public/proposals/send-due.
 *
 *   draft → scheduled → sending → sent | failed     (cancel: scheduled → draft)
 */

const MAX_FILES = 5;
const EDITABLE = ['draft', 'scheduled', 'failed'];
const WEBSITE_CTX = { actorLabel: 'Scheduler' };

const filesInclude = () => ({ model: ProposalFile, as: 'files', separate: true, order: [['position', 'ASC']] });
const senderInclude = () => ({ model: User, as: 'sender', attributes: userSummaryAttributes });

const loadProposal = (id, transaction) =>
  Proposal.findByPk(id, { include: [filesInclude(), senderInclude(), { model: User, as: 'createdBy', attributes: userSummaryAttributes }], transaction });

/** The deal (only if `actor` may see it) — every proposal call goes through here. */
const dealFor = (dealId, actor) => dealService.getDealById(dealId, actor);

const getProposalOrFail = async (dealId, proposalId) => {
  const proposal = await loadProposal(proposalId);
  if (!proposal || proposal.dealId !== dealId) throw new ApiError(httpStatus.NOT_FOUND, 'Proposal not found');
  return proposal;
};

const listProposals = async (dealId, actor) => {
  await dealFor(dealId, actor);
  const rows = await Proposal.findAll({
    where: { dealId },
    include: [filesInclude(), senderInclude()],
    order: [['createdAt', 'DESC']],
  });
  return rows.map((p) => p.toJSON());
};

/* ----------------------------------------------------------------------------
 * Files
 * ------------------------------------------------------------------------- */

/** Upload a file for a proposal on this deal (before or after the proposal is saved). */
const uploadFile = async (dealId, file, ctx = {}) => {
  await dealFor(dealId, ctx.actor);
  const row = await ProposalFile.create({
    dealId,
    filename: (file.originalname || 'file').slice(0, 255),
    mimeType: file.mimetype,
    size: file.size,
    data: file.buffer,
    uploadedById: ctx.actor?.id ?? null,
  });
  return row.toJSON();
};

const getFile = async (dealId, fileId, actor) => {
  await dealFor(dealId, actor);
  const file = await ProposalFile.unscoped().findByPk(fileId);
  if (!file || file.dealId !== dealId) throw new ApiError(httpStatus.NOT_FOUND, 'File not found');
  return file;
};

/** Attach exactly `fileIds` (in order) to the proposal; files dropped from it are deleted. */
const syncFiles = async (proposal, fileIds, transaction) => {
  const ids = [...new Set(fileIds)];
  if (ids.length > MAX_FILES) throw new ApiError(httpStatus.BAD_REQUEST, `Attach up to ${MAX_FILES} files`);
  const files = ids.length ? await ProposalFile.findAll({ where: { id: { [Op.in]: ids } }, transaction }) : [];
  if (files.length !== ids.length || files.some((f) => f.dealId !== proposal.dealId || (f.proposalId && f.proposalId !== proposal.id)))
    throw new ApiError(httpStatus.BAD_REQUEST, 'An attached file is missing; upload it again');
  await ProposalFile.destroy({ where: { proposalId: proposal.id, ...(ids.length && { id: { [Op.notIn]: ids } }) }, transaction });
  for (const [position, fid] of ids.entries()) {
    await ProposalFile.update({ proposalId: proposal.id, position }, { where: { id: fid }, transaction });
  }
};

/* ----------------------------------------------------------------------------
 * Sending
 * ------------------------------------------------------------------------- */

/** Recipients' email addresses (customers on the deal without one are skipped). */
const recipientsOf = async (proposal) => {
  const contacts = await Contact.findAll({ where: { id: { [Op.in]: proposal.recipientIds } }, attributes: ['id', 'firstName', 'lastName', 'email'] });
  const ordered = proposal.recipientIds.map((cid) => contacts.find((c) => c.id === cid)).filter(Boolean);
  return { contacts: ordered, to: [...new Set(ordered.map((c) => c.email?.toLowerCase()).filter(Boolean))] };
};

/**
 * Email it now. Claims the row first (scheduled/draft/failed → sending) so a timer and a cron
 * can't send the same proposal twice. Moves an early deal to "Proposal sent".
 */
const deliver = async (proposalId, ctx) => {
  const [claimed] = await Proposal.update(
    { status: 'sending', error: null },
    { where: { id: proposalId, status: { [Op.in]: EDITABLE } } }
  );
  if (!claimed) return null;
  const proposal = await loadProposal(proposalId);
  const deal = await dealService.loadDeal(proposal.dealId);
  const label = `${proposal.reference} for deal ${deal.reference}`;
  try {
    const { to } = await recipientsOf(proposal);
    if (!to.length) throw new Error('None of the chosen customers has an email address');
    const files = await ProposalFile.unscoped().findAll({ where: { proposalId }, order: [['position', 'ASC']] });
    const sender = proposal.sender || (await User.findByPk(proposal.senderId, { attributes: userSummaryAttributes }));
    const ok = await emailService.send(
      'dealProposal',
      to,
      { proposal: proposal.get(), deal: deal.toJSON(), sender, files },
      {
        cc: proposal.cc,
        replyTo: sender?.email || undefined,
        attachments: files.map((f) => ({ filename: f.filename, content: f.data, contentType: f.mimeType })),
      }
    );
    if (!ok) throw new Error('The email server did not accept the message');
    const sentAt = new Date();
    await proposal.update({ status: 'sent', sentAt, sentTo: to, error: null });

    // a proposal going out means the deal is at "Proposal sent" (if it wasn't further already)
    let moved = null;
    if (deal.isOpen && OPEN_DEAL_STAGES.indexOf(deal.stage) < OPEN_DEAL_STAGES.indexOf('proposal_sent')) {
      moved = [deal.stage, 'proposal_sent'];
      await deal.update({ stage: 'proposal_sent', stageChangedAt: sentAt });
    }
    if (proposal.scheduledAt && proposal.senderId) {
      await notificationService.notify({
        to: proposal.senderId,
        type: 'proposal.sent',
        title: `Scheduled proposal ${proposal.reference} was sent`,
        body: `${proposal.subject} · to ${to.join(', ')}`,
        link: `/sales/${deal.id}`,
        entity: { type: 'deal', id: deal.id },
        actorName: 'Scheduler',
      });
    }
    await activityService.log(ctx, {
      action: activityActions.PROPOSAL_SENT,
      description: `sent proposal ${label} to ${to.join(', ')}`,
      entity: dealService.dealEntity(deal),
      metadata: {
        proposal: proposal.reference,
        subject: proposal.subject,
        files: files.length,
        scheduled: proposal.scheduledAt ? true : undefined,
        ...(moved && { changes: { stage: moved } }),
      },
    });
    return loadProposal(proposalId);
  } catch (err) {
    await Proposal.update({ status: 'failed', error: err.message.slice(0, 500) }, { where: { id: proposalId } });
    if (proposal.senderId) {
      await notificationService.notify({
        to: proposal.senderId,
        type: 'proposal.failed',
        title: `Proposal ${proposal.reference} was not sent`,
        body: `${proposal.subject} · ${err.message}`.slice(0, 500),
        link: `/sales/${deal.id}`,
        entity: { type: 'deal', id: deal.id },
        actorName: 'Scheduler',
      });
    }
    await activityService.log(ctx, {
      action: activityActions.PROPOSAL_FAILED,
      description: `could not send proposal ${label}: ${err.message}`,
      entity: dealService.dealEntity(deal),
      metadata: { proposal: proposal.reference },
    });
    logger.warn(`Proposal ${proposal.reference}: ${err.message}`);
    return loadProposal(proposalId);
  }
};

/** Send every scheduled proposal whose time has come. Returns { checked, sent, failed }. */
const sendDueProposals = async () => {
  const due = await Proposal.findAll({
    where: { status: 'scheduled', scheduledAt: { [Op.lte]: new Date() } },
    attributes: ['id', 'senderId'],
    order: [['scheduledAt', 'ASC']],
    limit: 50,
  });
  const summary = { checked: due.length, sent: 0, failed: 0 };
  for (const p of due) {
    // the activity log shows who scheduled it
    const sender = p.senderId ? await User.findByPk(p.senderId) : null;
    const result = await deliver(p.id, sender ? { actor: sender } : WEBSITE_CTX);
    if (result?.status === 'sent') summary.sent += 1;
    else if (result) summary.failed += 1;
  }
  return summary;
};

/** Long-running servers: send due proposals every PROPOSAL_CHECK_SECONDS (and tidy old read notifications hourly). */
const startScheduler = () => {
  const seconds = config.proposals.checkSeconds;
  if (!seconds) return () => {};
  let busy = false;
  let lastPrune = 0;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      const s = await sendDueProposals();
      if (s.checked) logger.info(`Proposals: ${s.sent} sent, ${s.failed} failed`);
      if (Date.now() - lastPrune > 3600e3) {
        lastPrune = Date.now();
        await notificationService.prune();
      }
    } catch (err) {
      logger.warn(`Proposal check failed: ${err.message}`);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(run, seconds * 1000);
  timer.unref?.();
  return () => clearInterval(timer);
};

/* ----------------------------------------------------------------------------
 * Create / update / cancel / delete
 * ------------------------------------------------------------------------- */

/** Customers picked must be on the deal. Defaults to every customer with an email. */
const resolveRecipients = (deal, recipientIds) => {
  const onDeal = (deal.contacts?.length ? deal.contacts : [deal.contact]).filter(Boolean);
  const ids = recipientIds?.length ? [...new Set(recipientIds)] : onDeal.filter((c) => c.email).map((c) => c.id);
  if (ids.some((id) => !onDeal.some((c) => c.id === id)))
    throw new ApiError(httpStatus.BAD_REQUEST, 'Send the proposal to customers on this deal');
  if (!ids.length) throw new ApiError(httpStatus.BAD_REQUEST, 'None of the customers on this deal has an email address');
  if (!onDeal.some((c) => ids.includes(c.id) && c.email))
    throw new ApiError(httpStatus.BAD_REQUEST, 'None of the chosen customers has an email address');
  return ids;
};

/** What happens after saving: 'send' now, 'schedule' for sendAt, or keep a 'draft'. */
const intentOf = ({ sendAt, draft }) => {
  if (draft) return 'draft';
  if (sendAt) {
    if (new Date(sendAt).getTime() <= Date.now() + 30000) return 'send'; // "scheduled" for now = send now
    return 'schedule';
  }
  return 'send';
};

const scheduleLog = async (proposal, deal, ctx, before) => {
  if (proposal.status === 'scheduled' && (before?.status !== 'scheduled' || +before.scheduledAt !== +proposal.scheduledAt)) {
    await activityService.log(ctx, {
      action: activityActions.PROPOSAL_SCHEDULED,
      description: `scheduled proposal ${proposal.reference} for deal ${deal.reference}`,
      entity: dealService.dealEntity(deal),
      metadata: { proposal: proposal.reference, subject: proposal.subject, scheduledAt: proposal.scheduledAt },
    });
  }
};

/**
 * body: { subject, message, recipientIds[], cc[], includeProducts, fileIds[], sendAt (ISO; none = now), draft }
 */
const createProposal = async (dealId, rawBody, ctx = {}) => {
  const { fileIds = [], sendAt, draft, recipientIds, ...body } = normalize(rawBody);
  const deal = await dealFor(dealId, ctx.actor);
  const intent = intentOf({ sendAt, draft });
  const created = await sequelize.transaction(async (transaction) => {
    const proposal = await Proposal.create(
      {
        ...body,
        cc: body.cc || [],
        dealId,
        recipientIds: resolveRecipients(deal, recipientIds),
        status: intent === 'schedule' ? 'scheduled' : 'draft',
        scheduledAt: intent === 'schedule' ? sendAt : null,
        senderId: ctx.actor?.id ?? null,
        createdById: ctx.actor?.id ?? null,
      },
      { transaction }
    );
    await syncFiles(proposal, fileIds, transaction);
    return proposal;
  });
  const full = await loadProposal(created.id);
  await scheduleLog(full, deal, ctx, null);
  if (intent === 'send') return (await deliver(full.id, ctx)).toJSON();
  return full.toJSON();
};

const updateProposal = async (dealId, proposalId, rawBody, ctx = {}) => {
  const { fileIds, sendAt, draft, recipientIds, ...body } = normalize(rawBody);
  const deal = await dealFor(dealId, ctx.actor);
  const proposal = await getProposalOrFail(dealId, proposalId);
  if (!EDITABLE.includes(proposal.status)) throw new ApiError(httpStatus.BAD_REQUEST, `This proposal was already ${proposal.status}`);
  const before = { status: proposal.status, scheduledAt: proposal.scheduledAt };
  const intent = sendAt === undefined && draft === undefined ? null : intentOf({ sendAt, draft });
  await sequelize.transaction(async (transaction) => {
    ['subject', 'message', 'cc', 'includeProducts'].forEach((k) => {
      if (body[k] !== undefined) proposal.set(k, k === 'cc' ? body[k] || [] : body[k]);
    });
    if (recipientIds !== undefined) proposal.recipientIds = resolveRecipients(deal, recipientIds);
    if (intent === 'schedule') {
      proposal.status = 'scheduled';
      proposal.scheduledAt = sendAt;
    } else if (intent === 'draft') {
      proposal.status = 'draft';
      proposal.scheduledAt = null;
    }
    proposal.senderId = ctx.actor?.id ?? proposal.senderId;
    await proposal.save({ transaction });
    if (fileIds) await syncFiles(proposal, fileIds, transaction);
  });
  const full = await loadProposal(proposal.id);
  await scheduleLog(full, deal, ctx, before);
  if (intent === 'send') return (await deliver(full.id, ctx)).toJSON();
  return full.toJSON();
};

const sendNow = async (dealId, proposalId, ctx = {}) => {
  await dealFor(dealId, ctx.actor);
  const proposal = await getProposalOrFail(dealId, proposalId);
  if (!EDITABLE.includes(proposal.status)) throw new ApiError(httpStatus.BAD_REQUEST, `This proposal was already ${proposal.status}`);
  if (ctx.actor) await proposal.update({ senderId: ctx.actor.id });
  const result = await deliver(proposal.id, ctx);
  if (!result) throw new ApiError(httpStatus.CONFLICT, 'This proposal is being sent right now');
  return result.toJSON();
};

/** Stop a scheduled proposal (it goes back to a draft). */
const cancelSchedule = async (dealId, proposalId, ctx = {}) => {
  const deal = await dealFor(dealId, ctx.actor);
  const proposal = await getProposalOrFail(dealId, proposalId);
  if (proposal.status !== 'scheduled') throw new ApiError(httpStatus.BAD_REQUEST, 'This proposal is not scheduled');
  const [updated] = await Proposal.update({ status: 'draft', scheduledAt: null }, { where: { id: proposal.id, status: 'scheduled' } });
  if (!updated) throw new ApiError(httpStatus.CONFLICT, 'This proposal is being sent right now');
  await activityService.log(ctx, {
    action: activityActions.PROPOSAL_UNSCHEDULED,
    description: `cancelled the scheduled send of proposal ${proposal.reference} (deal ${deal.reference})`,
    entity: dealService.dealEntity(deal),
    metadata: { proposal: proposal.reference },
  });
  return (await loadProposal(proposal.id)).toJSON();
};

/** Drafts, scheduled and failed proposals can be deleted; sent ones stay on record. */
const deleteProposal = async (dealId, proposalId, ctx = {}) => {
  const deal = await dealFor(dealId, ctx.actor);
  const proposal = await getProposalOrFail(dealId, proposalId);
  if (!EDITABLE.includes(proposal.status)) throw new ApiError(httpStatus.BAD_REQUEST, 'Sent proposals stay on the deal for the record');
  await proposal.destroy();
  await activityService.log(ctx, {
    action: activityActions.PROPOSAL_DELETED,
    description: `deleted ${proposal.status} proposal ${proposal.reference} (deal ${deal.reference})`,
    entity: dealService.dealEntity(deal),
    metadata: { proposal: proposal.reference, subject: proposal.subject },
  });
};

module.exports = {
  MAX_FILES,
  listProposals,
  uploadFile,
  getFile,
  createProposal,
  updateProposal,
  sendNow,
  cancelSchedule,
  deleteProposal,
  sendDueProposals,
  startScheduler,
};

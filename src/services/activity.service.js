const { Op } = require('sequelize');
const { ActivityLog, User } = require('../models');
const { entityTypes } = require('../config/activity');
const logger = require('../config/logger');

/**
 * Append an entry to the audit trail. Never throws — a logging failure must not
 * break the request that triggered it.
 *
 * @param {Object} ctx - from utils/requestContext (actor, ip, userAgent)
 * @param {Object} entry
 * @param {string} entry.action - config/activity activityActions value
 * @param {string} entry.description - human sentence WITHOUT the actor's name, e.g. "created user Sara Khan"
 * @param {{type: string, id: string, label?: string}} [entry.entity]
 * @param {Object} [entry.metadata] - e.g. { changes: { firstName: ['Old', 'New'] } }
 * @param {User} [entry.actor] - overrides ctx.actor (e.g. on login, before req.user exists)
 * @param {string} [entry.actorLabel] - name shown when there is no signed-in actor (default "System", e.g. "Website")
 */
const log = async (ctx = {}, { action, description, entity, metadata, actor, actorLabel } = {}) => {
  const who = actor || ctx.actor;
  try {
    await ActivityLog.create({
      actorId: who?.id ?? null,
      actorName: who ? who.fullName || who.email : actorLabel || ctx.actorLabel || 'System',
      action,
      entityType: entity?.type ?? null,
      entityId: entity?.id ?? null,
      entityLabel: entity?.label ?? null,
      description,
      metadata: metadata ?? null,
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    });
  } catch (err) {
    logger.warn(`activity log failed (${action}): ${err.message}`);
  }
};

const actorInclude = [
  { model: User, as: 'actor', attributes: ['id', 'firstName', 'lastName', 'email', 'avatarId', 'avatarUrl'] },
];

/**
 * @param {Object} filter - { actorId, entityType, entityId, action (prefix ok: "user."), search, from, to }
 */
const queryActivity = async (filter = {}, options = {}) => {
  const where = {};
  if (filter.actorId) where.actorId = filter.actorId;
  if (filter.entityType) where.entityType = filter.entityType;
  if (filter.entityId) where.entityId = filter.entityId;
  if (filter.action) {
    where.action = filter.action.endsWith('.') ? { [Op.startsWith]: filter.action } : filter.action;
  }
  if (filter.from || filter.to) {
    where.createdAt = {
      ...(filter.from && { [Op.gte]: filter.from }),
      ...(filter.to && { [Op.lte]: filter.to }),
    };
  }
  if (filter.search) {
    const term = `%${filter.search}%`;
    where[Op.or] = [
      { actorName: { [Op.iLike]: term } },
      { entityLabel: { [Op.iLike]: term } },
      { description: { [Op.iLike]: term } },
    ];
  }
  return ActivityLog.paginate(where, { sortBy: 'createdAt:desc', ...options, include: actorInclude });
};

/**
 * Activity for one user.
 * scope "performed" = things they did, "received" = things done to their account, "all" = both.
 */
const queryUserActivity = async (userId, scope = 'all', options = {}) => {
  const performed = { actorId: userId };
  const received = { entityType: entityTypes.USER, entityId: userId };
  let where;
  if (scope === 'performed') where = performed;
  else if (scope === 'received') where = received;
  else where = { [Op.or]: [performed, received] };
  return ActivityLog.paginate(where, { sortBy: 'createdAt:desc', ...options, include: actorInclude });
};

/** Timeline for one record (booking, ticket, book, …). */
const queryEntityActivity = (entityType, entityId, options = {}) =>
  ActivityLog.paginate({ entityType, entityId }, { sortBy: 'createdAt:desc', limit: 20, ...options, include: actorInclude });

module.exports = { log, queryActivity, queryUserActivity, queryEntityActivity };

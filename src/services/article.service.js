const { Op } = require('sequelize');
const { status: httpStatus } = require('http-status');
const { Article, MediaFile, User, sequelize } = require('../models');
const ApiError = require('../utils/ApiError');
const { normalize, applyChanges, slugify } = require('../utils/records');
const { activityActions, entityTypes } = require('../config/activity');
const { articleCategories } = require('../config/enums');
const activityService = require('./activity.service');
const mediaService = require('./media.service');
const { userSummaryAttributes } = require('./staff.service');
const cache = require('./cache.service');

const FIELDS = [
  'title',
  'slug',
  'excerpt',
  'content',
  'coverId',
  'coverAlt',
  'category',
  'tags',
  'seoTitle',
  'seoDescription',
  'wordCount',
  'readingMinutes',
];
const WORDS_PER_MINUTE = 220;
const MAX_TAGS = 10;

const people = (as) => ({ model: User, as, attributes: userSummaryAttributes });
const editorIncludes = [{ model: MediaFile, as: 'cover' }, people('createdBy'), people('updatedBy')];
const listIncludes = [people('updatedBy')];

const articleEntity = (a) => ({ type: entityTypes.ARTICLE, id: a.id, label: a.title });
const categoryLabel = (v) => articleCategories.find((c) => c.value === v)?.label || v;

/** Words in the Markdown body (syntax stripped) and an estimated reading time. */
const measure = (content) => {
  const text = String(content || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ') // images
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // links → their text
    .replace(/[#>*_`~|-]+/g, ' ');
  const wordCount = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) || []).length;
  return { wordCount, readingMinutes: wordCount ? Math.max(1, Math.round(wordCount / WORDS_PER_MINUTE)) : 0 };
};

/** Trim, lowercase, de-duplicate. */
const cleanTags = (tags) => {
  const seen = new Set();
  (tags || []).forEach((t) => {
    const tag = String(t || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
    if (tag) seen.add(tag);
  });
  if (seen.size > MAX_TAGS) throw new ApiError(httpStatus.BAD_REQUEST, `Use at most ${MAX_TAGS} tags`);
  return [...seen];
};

/* ----------------------------------------------------------------------------
 * Queries
 * ------------------------------------------------------------------------- */

const getArticleById = async (id) => {
  const article = await Article.findByPk(id, { include: editorIncludes });
  if (!article) throw new ApiError(httpStatus.NOT_FOUND, 'Article not found');
  return article;
};

/** status: draft | published (live now) | scheduled (published, future date) | archived */
const buildWhere = (filter = {}) => {
  const now = new Date();
  const where = {};
  if (filter.status === 'scheduled') Object.assign(where, { status: 'published', publishedAt: { [Op.gt]: now } });
  else if (filter.status === 'published') Object.assign(where, { status: 'published', publishedAt: { [Op.lte]: now } });
  else if (filter.status) where.status = filter.status;
  if (filter.category) where.category = filter.category;
  if (filter.tag) where.tags = { [Op.contains]: [String(filter.tag).toLowerCase()] };
  if (filter.search) {
    const term = `%${filter.search}%`;
    where[Op.or] = [
      { title: { [Op.iLike]: term } },
      { excerpt: { [Op.iLike]: term } },
      { tags: { [Op.contains]: [filter.search.toLowerCase()] } },
    ];
  }
  return where;
};

/** Listing (without the body, which can be long). */
const queryArticles = (filter = {}, options = {}) =>
  Article.paginate(buildWhere(filter), {
    sortBy: 'updatedAt:desc',
    ...options,
    include: listIncludes,
    attributes: { exclude: ['content'] },
  });

const computeArticleStats = async () => {
  const [row] = await Article.findAll({
    attributes: [
      [sequelize.fn('COUNT', sequelize.col('id')), 'total'],
      [sequelize.literal(`COUNT(*) FILTER (WHERE status = 'draft')`), 'draft'],
      [sequelize.literal(`COUNT(*) FILTER (WHERE status = 'published' AND published_at <= now())`), 'published'],
      [sequelize.literal(`COUNT(*) FILTER (WHERE status = 'published' AND published_at > now())`), 'scheduled'],
      [sequelize.literal(`COUNT(*) FILTER (WHERE status = 'archived')`), 'archived'],
    ],
    raw: true,
  });
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v)]));
};

/** Tags already in use, most used first (for the editor's suggestions). */
const computeArticleTags = async () => {
  const [rows] = await sequelize.query(
    'SELECT tag, COUNT(*)::int AS count FROM articles, unnest(tags) AS tag GROUP BY tag ORDER BY count DESC, tag ASC LIMIT 200'
  );
  return rows;
};

/* ---- public website: published and already live ---- */
const liveWhere = () => ({ status: 'published', publishedAt: { [Op.lte]: new Date() } });

const computePublishedArticles = (filter = {}, options = {}) =>
  Article.paginate(
    { ...buildWhere({ category: filter.category, tag: filter.tag, search: filter.search }), ...liveWhere() },
    { sortBy: 'publishedAt:desc', limit: 12, ...options, attributes: { exclude: ['content'] } }
  );

const getPublishedBySlug = async (slug) => {
  const article = await Article.findOne({ where: { slug, ...liveWhere() } });
  if (!article) throw new ApiError(httpStatus.NOT_FOUND, 'Article not found');
  return article;
};

/* ----------------------------------------------------------------------------
 * Mutations (all audited)
 * ------------------------------------------------------------------------- */

const uniqueSlug = async (wanted, excludeId) => {
  const base = slugify(wanted);
  if (!base) throw new ApiError(httpStatus.BAD_REQUEST, 'The title must contain letters or numbers');
  let slug = base;
  for (let n = 2; ; n += 1) {
    const clash = await Article.findOne({
      where: { slug, ...(excludeId && { id: { [Op.ne]: excludeId } }) },
      attributes: ['id'],
    });
    if (!clash) return slug;
    slug = `${base}-${n}`;
  }
};

const assertSlugFree = async (slug, excludeId) => {
  const clash = await Article.findOne({
    where: { slug, ...(excludeId && { id: { [Op.ne]: excludeId } }) },
    attributes: ['id'],
  });
  if (clash) throw new ApiError(httpStatus.CONFLICT, 'Another article already uses this web address');
};

const assertCover = async (coverId) => {
  if (coverId && !(await MediaFile.findByPk(coverId, { attributes: ['id'] }))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'The cover image was not found. Upload it again.');
  }
};

/** Shared clean-up of a create/update body. */
const prepare = async (body, existing) => {
  if (body.tags !== undefined) body.tags = cleanTags(body.tags);
  if (body.coverId) await assertCover(body.coverId);
  if (body.content !== undefined) Object.assign(body, measure(body.content));
  if (body.slug !== undefined) {
    const slug = slugify(body.slug || body.title || existing?.title);
    if (!slug) throw new ApiError(httpStatus.BAD_REQUEST, 'The web address must contain letters or numbers');
    await assertSlugFree(slug, existing?.id);
    // eslint-disable-next-line no-param-reassign
    body.slug = slug;
  }
  return body;
};

const createArticle = async (rawBody, ctx = {}) => {
  const body = await prepare(normalize(rawBody));
  const article = await Article.create({
    ...body,
    tags: body.tags || [],
    slug: body.slug || (await uniqueSlug(body.title)),
    status: 'draft',
    createdById: ctx.actor?.id ?? null,
    updatedById: ctx.actor?.id ?? null,
  });
  await activityService.log(ctx, {
    action: activityActions.ARTICLE_CREATED,
    description: `started article ${article.title}`,
    entity: articleEntity(article),
  });
  return getArticleById(article.id);
};

const updateArticle = async (id, rawBody, ctx = {}) => {
  const article = await getArticleById(id);
  const body = await prepare(normalize(rawBody), article);
  if (article.status === 'published') {
    if (body.content === null || body.excerpt === null)
      throw new ApiError(httpStatus.BAD_REQUEST, 'A published article needs a summary and content. Unpublish it first.');
  }
  const oldCover = article.coverId;
  const changes = applyChanges(article, body, FIELDS);
  // the measured counts change with content; don't report them as edits of their own
  delete changes.wordCount;
  delete changes.readingMinutes;
  if (!Object.keys(changes).length) return article;
  article.updatedById = ctx.actor?.id ?? null;
  await article.save();
  if (changes.coverId && oldCover) await mediaService.deleteMedia(oldCover);
  // keep the audit trail readable
  if (changes.coverId) changes.coverId = ['previous cover', 'new cover'];
  if (changes.content) changes.content = ['…', '…'];
  if (changes.category) changes.category = changes.category.map(categoryLabel);
  if (changes.tags) changes.tags = changes.tags.map((t) => (t || []).join(', '));
  await activityService.log(ctx, {
    action: activityActions.ARTICLE_UPDATED,
    description: `updated article ${article.title}`,
    entity: articleEntity(article),
    metadata: { changes },
  });
  return getArticleById(id);
};

/**
 * draft | published | archived. Publishing needs a summary and content.
 * publishedAt in the future schedules it; without one, a first publish goes live now
 * and a re-publish keeps the original date.
 */
const setArticleStatus = async (id, status, publishedAt, ctx = {}) => {
  const article = await getArticleById(id);
  const from = article.isScheduled ? 'scheduled' : article.status;
  if (status === 'published') {
    const missing = [!article.excerpt && 'a summary', !article.wordCount && 'some content'].filter(Boolean);
    if (missing.length) throw new ApiError(httpStatus.BAD_REQUEST, `Add ${missing.join(' and ')} before publishing`);
    if (publishedAt) {
      article.publishedAt = new Date(publishedAt);
    } else if (article.status === 'published') {
      return article; // already live or scheduled, nothing to change
    } else if (!article.publishedAt || new Date(article.publishedAt) > new Date()) {
      article.publishedAt = new Date(); // first publish (or an old schedule) → live now
    } // re-publishing keeps the original date
    if (article.status === 'published' && !article.changed('publishedAt')) return article;
  } else if (article.status === status) {
    return article;
  }
  article.status = status;
  article.updatedById = ctx.actor?.id ?? null;
  await article.save();
  const to = article.isScheduled ? 'scheduled' : status;
  const when = article.publishedAt ? new Date(article.publishedAt).toISOString() : null;
  const description = {
    scheduled: `scheduled ${article.title} to go live on the website`,
    published: `published ${article.title} on the website`,
    draft: `unpublished ${article.title}`,
    archived: `archived ${article.title}`,
  }[to];
  await activityService.log(ctx, {
    action: status === 'published' ? activityActions.ARTICLE_PUBLISHED : activityActions.ARTICLE_UNPUBLISHED,
    description,
    entity: articleEntity(article),
    metadata: { changes: { status: [from, to] }, ...(status === 'published' && { publishedAt: when }) },
  });
  return getArticleById(id);
};

const deleteArticle = async (id, ctx = {}) => {
  const article = await getArticleById(id);
  if (article.status === 'published')
    throw new ApiError(httpStatus.BAD_REQUEST, 'Unpublish this article before deleting it');
  const entity = articleEntity(article);
  await sequelize.transaction(async (transaction) => {
    await article.destroy({ transaction });
    await mediaService.deleteMedia(article.coverId, transaction);
  });
  await activityService.log(ctx, {
    action: activityActions.ARTICLE_DELETED,
    description: `deleted article ${entity.label}`,
    entity,
  });
};

/** Stats, the tag list and the public feed — all reads the website and list page hammer. */
const getArticleStats = cache.cached(() => 'article:stats', { tags: ['articles'] }, computeArticleStats);
const listTags = cache.cached(() => 'article:tags', { tags: ['articles'] }, computeArticleTags);
const listPublished = cache.cached(
  (filter = {}, options = {}) =>
    `article:published:${filter.category || ''}:${filter.tag || ''}:${filter.search || ''}:${options.page || 1}:${options.limit || ''}`,
  { tags: ['articles'] },
  computePublishedArticles
);

module.exports = {
  measure,
  getArticleById,
  queryArticles,
  getArticleStats,
  listTags,
  listPublished,
  getPublishedBySlug,
  // every write below drops the 'articles' tag once it succeeds
  ...cache.invalidating(['articles'], {
    createArticle,
    updateArticle,
    setArticleStatus,
    deleteArticle,
  }),
};

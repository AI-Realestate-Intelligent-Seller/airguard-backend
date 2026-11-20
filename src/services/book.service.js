const { Op } = require('sequelize');
const { status: httpStatus } = require('http-status');
const { Book, MediaFile, User, sequelize } = require('../models');
const ApiError = require('../utils/ApiError');
const { normalize, applyChanges, slugify } = require('../utils/records');
const { activityActions, entityTypes } = require('../config/activity');
const activityService = require('./activity.service');
const mediaService = require('./media.service');
const { userSummaryAttributes } = require('./staff.service');
const cache = require('./cache.service');

const FIELDS = [
  'title',
  'shortTitle',
  'subtitle',
  'author',
  'description',
  'language',
  'isbn',
  'pages',
  'price',
  'currency',
  'buyUrl',
  'coverId',
  'spineColor',
  'featured',
  'slug',
];
const coverInclude = { model: MediaFile, as: 'cover' };
const editorIncludes = [
  coverInclude,
  { model: User, as: 'createdBy', attributes: userSummaryAttributes },
  { model: User, as: 'updatedBy', attributes: userSummaryAttributes },
];

const bookEntity = (b) => ({ type: entityTypes.BOOK, id: b.id, label: b.title });

/* ----------------------------------------------------------------------------
 * Queries
 * ------------------------------------------------------------------------- */

const getBookById = async (id) => {
  const book = await Book.findByPk(id, { include: editorIncludes });
  if (!book) throw new ApiError(httpStatus.NOT_FOUND, 'Book not found');
  return book;
};

const queryBooks = (filter = {}, options = {}) => {
  const where = {};
  if (filter.status) where.status = filter.status;
  if (filter.search) {
    const term = `%${filter.search}%`;
    where[Op.or] = [
      { title: { [Op.iLike]: term } },
      { subtitle: { [Op.iLike]: term } },
      { author: { [Op.iLike]: term } },
      { isbn: { [Op.iLike]: term } },
    ];
  }
  return Book.paginate(where, {
    sortBy: 'sortOrder:asc,createdAt:desc',
    limit: 100,
    ...options,
    include: [{ model: User, as: 'updatedBy', attributes: userSummaryAttributes }],
  });
};

const computeBookStats = async () => {
  const rows = await Book.findAll({
    attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
    group: ['status'],
    raw: true,
  });
  const byStatus = Object.fromEntries(rows.map((r) => [r.status, Number(r.count)]));
  return { byStatus, total: Object.values(byStatus).reduce((a, b) => a + b, 0) };
};

/** What the public website sees: published books only, in display order. */
const computePublishedBooks = () =>
  Book.findAll({
    where: { status: 'published' },
    order: [
      ['sortOrder', 'ASC'],
      ['publishedAt', 'DESC'],
    ],
  });

const getPublishedBySlug = async (slug) => {
  const book = await Book.findOne({ where: { slug, status: 'published' } });
  if (!book) throw new ApiError(httpStatus.NOT_FOUND, 'Book not found');
  return book;
};

/* ----------------------------------------------------------------------------
 * Mutations (all audited)
 * ------------------------------------------------------------------------- */

const uniqueSlug = async (wanted, excludeId) => {
  const base = slugify(wanted);
  if (!base) throw new ApiError(httpStatus.BAD_REQUEST, 'The title must contain letters or numbers');
  let slug = base;
  for (let n = 2; ; n += 1) {
    const clash = await Book.findOne({
      where: { slug, ...(excludeId && { id: { [Op.ne]: excludeId } }) },
      attributes: ['id'],
    });
    if (!clash) return slug;
    slug = `${base}-${n}`;
  }
};

const assertCover = async (coverId) => {
  if (coverId && !(await MediaFile.findByPk(coverId, { attributes: ['id'] }))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'The cover image was not found. Upload it again.');
  }
};

const createBook = async (rawBody, ctx = {}) => {
  const body = normalize(rawBody);
  await assertCover(body.coverId);
  if (body.slug && (await Book.findOne({ where: { slug: slugify(body.slug) } }))) {
    throw new ApiError(httpStatus.CONFLICT, 'Another book already uses this web address');
  }
  const slug = body.slug ? slugify(body.slug) : await uniqueSlug(body.title);
  const last = await Book.max('sortOrder');
  const book = await Book.create({
    ...body,
    slug,
    status: 'draft',
    sortOrder: (Number.isFinite(last) ? last : -1) + 1,
    createdById: ctx.actor?.id ?? null,
    updatedById: ctx.actor?.id ?? null,
  });
  await activityService.log(ctx, {
    action: activityActions.BOOK_CREATED,
    description: `added book ${book.title}`,
    entity: bookEntity(book),
  });
  return getBookById(book.id);
};

const updateBook = async (id, rawBody, ctx = {}) => {
  const body = normalize(rawBody);
  const book = await getBookById(id);
  if (body.coverId) await assertCover(body.coverId);
  if (body.slug !== undefined) {
    const slug = slugify(body.slug || book.title);
    const clash = await Book.findOne({ where: { slug, id: { [Op.ne]: id } } });
    if (clash) throw new ApiError(httpStatus.CONFLICT, 'Another book already uses this web address');
    body.slug = slug;
  }
  if (book.status === 'published' && body.coverId === null) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'A published book needs a cover. Unpublish it first or upload a new cover.');
  }
  const oldCover = book.coverId;
  const changes = applyChanges(book, body, FIELDS);
  if (!Object.keys(changes).length) return book;
  book.updatedById = ctx.actor?.id ?? null;
  await book.save();
  if (changes.coverId && oldCover) await mediaService.deleteMedia(oldCover);
  // don't put the cover ids in the audit trail — just note it changed
  if (changes.coverId) changes.coverId = ['previous cover', 'new cover'];
  if (changes.description) changes.description = ['…', '…'];
  await activityService.log(ctx, {
    action: activityActions.BOOK_UPDATED,
    description: `updated book ${book.title}`,
    entity: bookEntity(book),
    metadata: { changes },
  });
  return getBookById(id);
};

/** draft | published | archived. Publishing needs a cover, title and author. */
const setBookStatus = async (id, status, ctx = {}) => {
  const book = await getBookById(id);
  if (book.status === status) return book;
  if (status === 'published') {
    const missing = [!book.coverId && 'a cover image', !book.author && 'an author'].filter(Boolean);
    if (missing.length) throw new ApiError(httpStatus.BAD_REQUEST, `Add ${missing.join(' and ')} before publishing`);
  }
  const from = book.status;
  book.status = status;
  if (status === 'published' && !book.publishedAt) book.publishedAt = new Date();
  book.updatedById = ctx.actor?.id ?? null;
  await book.save();
  await activityService.log(ctx, {
    action: status === 'published' ? activityActions.BOOK_PUBLISHED : activityActions.BOOK_UNPUBLISHED,
    description:
      status === 'published'
        ? `published ${book.title} on the website`
        : `${status === 'archived' ? 'archived' : 'unpublished'} ${book.title}`,
    entity: bookEntity(book),
    metadata: { changes: { status: [from, status] } },
  });
  return getBookById(id);
};

/** Persist the display order (ids in the new order). */
const reorderBooks = async (ids, ctx = {}) => {
  await sequelize.transaction(async (transaction) => {
    await Promise.all(ids.map((id, index) => Book.update({ sortOrder: index }, { where: { id }, transaction })));
  });
  await activityService.log(ctx, {
    action: activityActions.BOOK_UPDATED,
    description: 'changed the bookstore display order',
    entity: { type: entityTypes.BOOK, id: ids[0], label: 'Bookstore order' },
  });
  return queryBooks({}, { limit: 100 });
};

const deleteBook = async (id, ctx = {}) => {
  const book = await getBookById(id);
  if (book.status === 'published') throw new ApiError(httpStatus.BAD_REQUEST, 'Unpublish this book before deleting it');
  const entity = bookEntity(book);
  await sequelize.transaction(async (transaction) => {
    await book.destroy({ transaction });
    await mediaService.deleteMedia(book.coverId, transaction);
  });
  await activityService.log(ctx, {
    action: activityActions.BOOK_DELETED,
    description: `deleted book ${entity.label}`,
    entity,
  });
};

/** Stats and the public catalogue: both the same for everyone, so one key each. */
const getBookStats = cache.cached(() => 'book:stats', { tags: ['books'] }, computeBookStats);
const listPublished = cache.cached(() => 'book:published', { tags: ['books'] }, computePublishedBooks);

module.exports = {
  getBookById,
  queryBooks,
  getBookStats,
  listPublished,
  getPublishedBySlug,
  // every write below drops the 'books' tag once it succeeds
  ...cache.invalidating(['books'], {
    createBook,
    updateBook,
    setBookStatus,
    reorderBooks,
    deleteBook,
  }),
};

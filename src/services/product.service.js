const { Op } = require('sequelize');
const { status: httpStatus } = require('http-status');
const { Brand, Product, ProductMedia, MediaFile, OrderItem, User, sequelize } = require('../models');
const ApiError = require('../utils/ApiError');
const { normalize, applyChanges, slugify } = require('../utils/records');
const { activityActions, entityTypes } = require('../config/activity');
const { productTypes } = require('../config/enums');
const activityService = require('./activity.service');
const mediaService = require('./media.service');
const { userSummaryAttributes } = require('./staff.service');
const cache = require('./cache.service');

/**
 * Product catalog (Phase 4): brands, products and their images.
 *
 * A product's images are sent as the whole ordered list `images: [{ mediaId, altText }]`;
 * the first one is the main image. Images dropped from the list are deleted with their file.
 */

const FIELDS = [
  'brandId',
  'sku',
  'slug',
  'name',
  'productType',
  'role',
  'summary',
  'positioning',
  'description',
  'bestFor',
  'price',
  'currency',
  'sourceUrl',
  'notes',
  'featured',
];
const BRAND_FIELDS = ['name', 'description', 'websiteUrl', 'accentColor', 'logoId'];

const brandInclude = { model: Brand, as: 'brand', attributes: ['id', 'slug', 'name', 'accentColor'] };
const imagesInclude = { model: ProductMedia, as: 'images' };
const editorIncludes = [
  brandInclude,
  imagesInclude,
  { model: User, as: 'createdBy', attributes: userSummaryAttributes },
  { model: User, as: 'updatedBy', attributes: userSummaryAttributes },
];

const productEntity = (p) => ({ type: entityTypes.PRODUCT, id: p.id, label: `${p.name} (${p.sku})` });
const typeLabel = (value) => productTypes.find((t) => t.value === value)?.label || value;

/* ----------------------------------------------------------------------------
 * Brands
 * ------------------------------------------------------------------------- */

const computeBrands = async () => {
  const [brands, counts] = await Promise.all([
    Brand.findAll({ order: [['sortOrder', 'ASC']] }),
    Product.findAll({
      attributes: ['brandId', 'status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      group: ['brandId', 'status'],
      raw: true,
    }),
  ]);
  return brands.map((b) => {
    const byStatus = Object.fromEntries(counts.filter((c) => c.brandId === b.id).map((c) => [c.status, Number(c.count)]));
    return { ...b.toJSON(), counts: { ...byStatus, total: Object.values(byStatus).reduce((a, n) => a + n, 0) } };
  });
};

const getBrandOrFail = async (id) => {
  const brand = await Brand.findByPk(id);
  if (!brand) throw new ApiError(httpStatus.NOT_FOUND, 'Brand not found');
  return brand;
};

const assertMedia = async (id, what) => {
  if (id && !(await MediaFile.findByPk(id, { attributes: ['id'] }))) {
    throw new ApiError(httpStatus.BAD_REQUEST, `The ${what} was not found. Upload it again.`);
  }
};

const updateBrand = async (id, rawBody, ctx = {}) => {
  const body = normalize(rawBody);
  const brand = await getBrandOrFail(id);
  if (body.logoId) await assertMedia(body.logoId, 'logo');
  const oldLogo = brand.logoId;
  const changes = applyChanges(brand, body, BRAND_FIELDS);
  if (!Object.keys(changes).length) return brand;
  await brand.save();
  if (changes.logoId && oldLogo) await mediaService.deleteMedia(oldLogo);
  if (changes.logoId) changes.logoId = ['previous logo', 'new logo'];
  if (changes.description) changes.description = ['…', '…'];
  await activityService.log(ctx, {
    action: activityActions.BRAND_UPDATED,
    description: `updated brand ${brand.name}`,
    entity: { type: entityTypes.BRAND, id: brand.id, label: brand.name },
    metadata: { changes },
  });
  return brand;
};

/* ----------------------------------------------------------------------------
 * Product queries
 * ------------------------------------------------------------------------- */

const getProductById = async (id) => {
  const product = await Product.findByPk(id, { include: editorIncludes });
  if (!product) throw new ApiError(httpStatus.NOT_FOUND, 'Product not found');
  return product;
};

/** Filter by brand slug. An unknown slug matches nothing. */
const brandWhere = async (slug) => {
  if (!slug) return {};
  const brand = await Brand.findOne({ where: { slug }, attributes: ['id'] });
  return { brandId: brand ? brand.id : null };
};

const queryProducts = async (filter = {}, options = {}) => {
  const where = await brandWhere(filter.brand);
  if (filter.status) where.status = filter.status;
  if (filter.productType) where.productType = filter.productType;
  if (filter.search) {
    const term = `%${filter.search}%`;
    where[Op.or] = [{ name: { [Op.iLike]: term } }, { sku: { [Op.iLike]: term } }, { role: { [Op.iLike]: term } }];
  }
  return Product.paginate(where, {
    sortBy: 'sortOrder:asc,name:asc',
    limit: 100,
    ...options,
    include: [brandInclude, imagesInclude, { model: User, as: 'updatedBy', attributes: userSummaryAttributes }],
  });
};

const computeProductStats = async () => {
  const rows = await Product.findAll({
    attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
    group: ['status'],
    raw: true,
  });
  const byStatus = Object.fromEntries(rows.map((r) => [r.status, Number(r.count)]));
  return { byStatus, total: Object.values(byStatus).reduce((a, b) => a + b, 0) };
};

/** Published products for the website, brand by brand in display order. */
const computePublishedProducts = async (brand) =>
  Product.findAll({
    where: { status: 'published', ...(await brandWhere(brand)) },
    include: [{ ...brandInclude, required: true }, imagesInclude],
    order: [
      [{ model: Brand, as: 'brand' }, 'sortOrder', 'ASC'],
      ['sortOrder', 'ASC'],
      ['name', 'ASC'],
    ],
  });

const getPublishedBySlug = async (slug) => {
  const product = await Product.findOne({ where: { slug, status: 'published' }, include: [brandInclude, imagesInclude] });
  if (!product) throw new ApiError(httpStatus.NOT_FOUND, 'Product not found');
  return product;
};

/* ----------------------------------------------------------------------------
 * Mutations (all audited)
 * ------------------------------------------------------------------------- */

const assertUnique = async (field, value, excludeId, message) => {
  const clash = await Product.findOne({
    where: { [field]: field === 'sku' ? { [Op.iLike]: value } : value, ...(excludeId && { id: { [Op.ne]: excludeId } }) },
    attributes: ['id'],
  });
  if (clash) throw new ApiError(httpStatus.CONFLICT, message);
};

const uniqueSlug = async (wanted, excludeId) => {
  const base = slugify(wanted);
  if (!base) throw new ApiError(httpStatus.BAD_REQUEST, 'The name must contain letters or numbers');
  let slug = base;
  for (let n = 2; ; n += 1) {
    const clash = await Product.findOne({
      where: { slug, ...(excludeId && { id: { [Op.ne]: excludeId } }) },
      attributes: ['id'],
    });
    if (!clash) return slug;
    slug = `${base}-${n}`;
  }
};

const assertType = (productType) => {
  if (productType && !productTypes.some((t) => t.value === productType)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Unknown product type');
  }
};

/** Check an image list before saving: every file exists and none belongs to another product. */
const checkImages = async (images, productId, transaction) => {
  const ids = images.map((i) => i.mediaId);
  if (new Set(ids).size !== ids.length) throw new ApiError(httpStatus.BAD_REQUEST, 'The same image is listed twice');
  if (!ids.length) return;
  const found = await MediaFile.count({ where: { id: ids }, transaction });
  if (found !== ids.length) throw new ApiError(httpStatus.BAD_REQUEST, 'An image was not found. Upload it again.');
  const taken = await ProductMedia.count({
    where: { mediaId: ids, ...(productId && { productId: { [Op.ne]: productId } }) },
    transaction,
  });
  if (taken) throw new ApiError(httpStatus.BAD_REQUEST, 'An image already belongs to another product. Upload a copy instead.');
};

/** Make the product's images exactly `images`, in that order. Returns { added, removed, changed }. */
const syncImages = async (productId, images, transaction) => {
  const current = await ProductMedia.findAll({ where: { productId }, transaction });
  const byMedia = new Map(current.map((m) => [m.mediaId, m]));
  const wanted = new Set(images.map((i) => i.mediaId));
  const removed = current.filter((m) => !wanted.has(m.mediaId));
  let changed = false;
  for (const [position, img] of images.entries()) {
    const altText = img.altText || null;
    const row = byMedia.get(img.mediaId);
    if (!row) {
      await ProductMedia.create({ productId, mediaId: img.mediaId, altText, position }, { transaction });
    } else if (row.position !== position || (row.altText || null) !== altText) {
      changed = true;
      await row.update({ position, altText }, { transaction });
    }
  }
  for (const row of removed) await mediaService.deleteMedia(row.mediaId, transaction);
  return { added: images.filter((i) => !byMedia.has(i.mediaId)).length, removed: removed.length, changed };
};

const createProduct = async (rawBody, ctx = {}) => {
  const { images = [], ...body } = normalize(rawBody);
  await getBrandOrFail(body.brandId);
  assertType(body.productType);
  await assertUnique('sku', body.sku, null, `Another product already uses SKU ${body.sku}`);
  if (body.slug) await assertUnique('slug', slugify(body.slug), null, 'Another product already uses this web address');
  const slug = body.slug ? slugify(body.slug) : await uniqueSlug(body.name);

  const product = await sequelize.transaction(async (transaction) => {
    await checkImages(images, null, transaction);
    const last = await Product.max('sortOrder', { where: { brandId: body.brandId }, transaction });
    const created = await Product.create(
      {
        ...body,
        slug,
        status: 'draft',
        sortOrder: (Number.isFinite(last) ? last : -1) + 1,
        createdById: ctx.actor?.id ?? null,
        updatedById: ctx.actor?.id ?? null,
      },
      { transaction }
    );
    await syncImages(created.id, images, transaction);
    return created;
  });
  await activityService.log(ctx, {
    action: activityActions.PRODUCT_CREATED,
    description: `added product ${product.name}`,
    entity: productEntity(product),
    metadata: { images: images.length },
  });
  return getProductById(product.id);
};

const updateProduct = async (id, rawBody, ctx = {}) => {
  const { images, ...body } = normalize(rawBody);
  const product = await getProductById(id);
  if (body.brandId && body.brandId !== product.brandId) await getBrandOrFail(body.brandId);
  assertType(body.productType);
  if (body.sku && body.sku.toLowerCase() !== product.sku.toLowerCase()) {
    await assertUnique('sku', body.sku, id, `Another product already uses SKU ${body.sku}`);
  }
  if (body.slug !== undefined) {
    body.slug = slugify(body.slug || product.name);
    await assertUnique('slug', body.slug, id, 'Another product already uses this web address');
  }
  if (product.status === 'published') {
    if (images && !images.length) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'A published product needs at least one image. Unpublish it first.');
    }
  }

  const changes = applyChanges(product, body, FIELDS);
  // lists: compare by content (applyChanges compares scalars)
  ['features', 'specs'].forEach((k) => {
    if (body[k] === undefined) return;
    const before = product.get(k) || [];
    if (JSON.stringify(before) !== JSON.stringify(body[k])) {
      changes[k] = [before, body[k]];
      product.set(k, body[k]);
    }
  });
  let imageChange = null;
  await sequelize.transaction(async (transaction) => {
    if (images) {
      await checkImages(images, id, transaction);
      imageChange = await syncImages(id, images, transaction);
    }
    if (Object.keys(changes).length || imageChange?.added || imageChange?.removed || imageChange?.changed) {
      product.updatedById = ctx.actor?.id ?? null;
      product.changed('updatedAt', true);
      await product.save({ transaction });
    }
  });

  if (imageChange && (imageChange.added || imageChange.removed || imageChange.changed)) {
    const parts = [
      imageChange.added && `${imageChange.added} added`,
      imageChange.removed && `${imageChange.removed} removed`,
      imageChange.changed && 'reordered or relabelled',
    ].filter(Boolean);
    changes.images = ['', parts.join(', ')];
  }
  if (!Object.keys(changes).length) return getProductById(id);
  // long text and lists: note that they changed, not the whole before/after
  ['description', 'summary', 'positioning', 'bestFor', 'notes'].forEach((k) => {
    if (changes[k]) changes[k] = ['…', '…'];
  });
  ['features', 'specs'].forEach((k) => {
    if (changes[k]) changes[k] = [`${changes[k][0]?.length ?? 0} rows`, `${changes[k][1]?.length ?? 0} rows`];
  });
  if (changes.brandId) changes.brandId = ['previous brand', (await Brand.findByPk(product.brandId))?.name];
  if (changes.productType) changes.productType = changes.productType.map(typeLabel);
  await activityService.log(ctx, {
    action: activityActions.PRODUCT_UPDATED,
    description: `updated product ${product.name}`,
    entity: productEntity(product),
    metadata: { changes },
  });
  return getProductById(id);
};

/** draft | published | archived. Publishing needs a name, SKU and at least one image. */
const setProductStatus = async (id, status, ctx = {}) => {
  const product = await getProductById(id);
  if (product.status === status) return product;
  if (status === 'published' && !product.images.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Add at least one image before publishing');
  }
  const from = product.status;
  product.status = status;
  if (status === 'published' && !product.publishedAt) product.publishedAt = new Date();
  product.updatedById = ctx.actor?.id ?? null;
  await product.save();
  await activityService.log(ctx, {
    action: status === 'published' ? activityActions.PRODUCT_PUBLISHED : activityActions.PRODUCT_UNPUBLISHED,
    description:
      status === 'published'
        ? `published ${product.name} on the website`
        : `${status === 'archived' ? 'archived' : 'unpublished'} ${product.name}`,
    entity: productEntity(product),
    metadata: { changes: { status: [from, status] } },
  });
  return getProductById(id);
};

/** Display order within one brand (ids in the new order). */
const reorderProducts = async (brandId, ids, ctx = {}) => {
  const brand = await getBrandOrFail(brandId);
  const count = await Product.count({ where: { id: ids, brandId } });
  if (count !== ids.length) throw new ApiError(httpStatus.BAD_REQUEST, `Every product must belong to ${brand.name}`);
  await sequelize.transaction(async (transaction) => {
    await Promise.all(ids.map((pid, index) => Product.update({ sortOrder: index }, { where: { id: pid }, transaction })));
  });
  await activityService.log(ctx, {
    action: activityActions.PRODUCT_UPDATED,
    description: `changed the ${brand.name} display order`,
    entity: { type: entityTypes.BRAND, id: brand.id, label: brand.name },
  });
  return queryProducts({ brand: brand.slug }, { limit: 100 });
};

const deleteProduct = async (id, ctx = {}) => {
  const product = await getProductById(id);
  if (product.status === 'published') throw new ApiError(httpStatus.BAD_REQUEST, 'Unpublish this product before deleting it');
  const onOrders = await OrderItem.count({ where: { productId: id } });
  if (onOrders) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `This product is on ${onOrders} order line${onOrders === 1 ? '' : 's'}. Archive it instead to keep the order history linked.`
    );
  }
  const entity = productEntity(product);
  await sequelize.transaction(async (transaction) => {
    const mediaIds = product.images.map((i) => i.mediaId);
    await product.destroy({ transaction });
    for (const mediaId of mediaIds) await mediaService.deleteMedia(mediaId, transaction);
  });
  await activityService.log(ctx, {
    action: activityActions.PRODUCT_DELETED,
    description: `deleted product ${entity.label}`,
    entity,
  });
};

/**
 * Order lines → catalog. A line with a productId must point at a real product; a line without
 * one is linked by SKU when the catalog has it (website imports send SKUs, not our ids).
 */
const linkOrderItems = async (items = [], transaction) => {
  const ids = [...new Set(items.map((i) => i.productId).filter(Boolean))];
  const skus = [...new Set(items.filter((i) => !i.productId && i.sku).map((i) => String(i.sku).trim().toLowerCase()))];
  if (!ids.length && !skus.length) return items;
  const products = await Product.findAll({
    where: { [Op.or]: [...(ids.length ? [{ id: ids }] : []), ...skus.map((s) => ({ sku: { [Op.iLike]: s } }))] },
    include: [brandInclude],
    transaction,
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  const bySku = new Map(products.map((p) => [p.sku.toLowerCase(), p]));
  return items.map((i) => {
    if (i.productId) {
      const p = byId.get(i.productId);
      if (!p) throw new ApiError(httpStatus.BAD_REQUEST, `${i.name}: the linked product is no longer in the catalog`);
      return { ...i, brand: i.brand || p.brand?.slug || null, sku: i.sku || p.sku };
    }
    const p = i.sku ? bySku.get(String(i.sku).trim().toLowerCase()) : null;
    return p ? { ...i, productId: p.id, brand: i.brand || p.brand?.slug || null } : i;
  });
};

/** Stats, brands and the public catalogue are the same for everyone, so one key each. */
const getProductStats = cache.cached(() => 'product:stats', { tags: ['products'] }, computeProductStats);
const listBrands = cache.cached(() => 'product:brands', { tags: ['products'] }, computeBrands);
const listPublished = cache.cached((brand) => `product:published:${brand || 'all'}`, { tags: ['products'] }, computePublishedProducts);

module.exports = {
  getProductById,
  queryProducts,
  getProductStats,
  listBrands,
  listPublished,
  getPublishedBySlug,
  linkOrderItems,
  typeLabel,
  // every write below drops the 'products' tag once it succeeds
  ...cache.invalidating(['products'], {
    updateBrand,
    createProduct,
    updateProduct,
    setProductStatus,
    reorderProducts,
    deleteProduct,
  }),
};

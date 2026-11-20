const { status: httpStatus } = require('http-status');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const crypto = require('crypto');
const config = require('../config/config');
const ApiError = require('../utils/ApiError');
const {
  bookingService,
  supportService,
  newsletterService,
  bookService,
  articleService,
  inquiryService,
  inquiryInboxService,
  orderService,
  imapInboxService,
  productService,
  proposalService,
  notificationService,
} = require('../services');
const pick = require('../utils/pick');
const { articleCategories } = require('../config/enums');
const { NewsletterSubscription } = require('../models');
const pages = require('../emails/pages');

/**
 * Endpoints the public website calls. Responses expose only what a visitor
 * needs (a reference number), never internal records.
 */
const requestDemo = catchAsync(async (req, res) => {
  const booking = await bookingService.requestDemo(req.body, requestContext(req));
  res
    .status(httpStatus.CREATED)
    .send({ reference: booking.reference, message: 'Thanks! Our team will contact you to confirm a time.' });
});

const submitTicket = catchAsync(async (req, res) => {
  const ticket = await supportService.submitTicket(req.body, requestContext(req));
  res
    .status(httpStatus.CREATED)
    .send({
      reference: ticket.reference,
      message: 'Thanks! Your request has been received. Keep this reference for follow-ups.',
    });
});

const subscribe = catchAsync(async (req, res) => {
  await newsletterService.publicSubscribe(req.body, requestContext(req));
  res.send({ message: 'You are subscribed. Thank you!' });
});

const unsubscribe = catchAsync(async (req, res) => {
  await newsletterService.publicUnsubscribe(req.body, requestContext(req));
  res.send({ message: 'You have been unsubscribed.' });
});

/** Absolute cover URLs so the website can use them as-is. */
const publicBook = (req, book) => {
  const origin = `${req.protocol}://${req.get('host')}`;
  return {
    id: book.id,
    slug: book.slug,
    title: book.title,
    shortTitle: book.shortTitle || book.title,
    subtitle: book.subtitle,
    author: book.author,
    description: book.description,
    language: book.language,
    isbn: book.isbn,
    pages: book.pages,
    price: book.price,
    currency: book.currency,
    buyUrl: book.buyUrl,
    coverUrl: book.coverId ? `${origin}/api/v1/media/${book.coverId}` : null,
    spineColor: book.spineColor,
    featured: book.featured,
    publishedAt: book.publishedAt,
  };
};

const listBooks = catchAsync(async (req, res) => {
  const books = await bookService.listPublished();
  res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  res.send(books.map((b) => publicBook(req, b)));
});

const getBook = catchAsync(async (req, res) => {
  const book = await bookService.getPublishedBySlug(req.params.slug);
  res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  res.send(publicBook(req, book));
});

/**
 * A published product as the website sees it: content, price and absolute image URLs.
 * Internal fields (commercial positioning, notes, primary source) are not exposed.
 * Works on a model instance or the plain object the cache returns.
 */
const publicProduct = (req, record) => {
  const origin = `${req.protocol}://${req.get('host')}`;
  const p = typeof record.toJSON === 'function' ? record.toJSON() : record;
  const images = [...(p.images || [])]
    .sort((a, b) => a.position - b.position)
    .map((i) => ({ url: `${origin}/api/v1/media/${i.mediaId}`, alt: i.altText || p.name }));
  return {
    id: p.id,
    slug: p.slug,
    sku: p.sku,
    name: p.name,
    brand: p.brand ? { slug: p.brand.slug, name: p.brand.name } : null,
    type: { value: p.productType, label: productService.typeLabel(p.productType) },
    role: p.role,
    summary: p.summary,
    description: p.description,
    bestFor: p.bestFor,
    features: p.features || [],
    specs: p.specs || [],
    // null = "price on request"
    price: p.price === null || p.price === undefined ? null : Number(p.price),
    currency: p.currency,
    featured: p.featured,
    imageUrl: images[0]?.url ?? null,
    images,
    publishedAt: p.publishedAt,
  };
};

const listProducts = catchAsync(async (req, res) => {
  const products = await productService.listPublished(req.validated.query.brand);
  res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  res.send(products.map((p) => publicProduct(req, p)));
});

const getProduct = catchAsync(async (req, res) => {
  const product = await productService.getPublishedBySlug(req.params.slug);
  res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  res.send(publicProduct(req, product));
});

/** The three brands with how many products each has on the website. */
const listBrands = catchAsync(async (req, res) => {
  const origin = `${req.protocol}://${req.get('host')}`;
  const brands = await productService.listBrands();
  res.set('Cache-Control', 'public, max-age=300');
  res.send(
    brands.map((b) => ({
      slug: b.slug,
      name: b.name,
      description: b.description,
      websiteUrl: b.websiteUrl,
      accentColor: b.accentColor,
      logoUrl: b.logoId ? `${origin}/api/v1/media/${b.logoId}` : null,
      productCount: b.counts?.published || 0,
    }))
  );
});

/** Inboxes the contact form can post to: [{ key, name, description }]. */
const listInquiryTopics = catchAsync(async (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.send(await inquiryInboxService.listPublicInboxes());
});

const submitInquiry = catchAsync(async (req, res) => {
  const inquiry = await inquiryService.submitInquiry(req.body, requestContext(req));
  res
    .status(httpStatus.CREATED)
    .send({ reference: inquiry.reference, message: 'Thanks! Our team will get back to you shortly.' });
});

const sameSecret = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};

/** GET|POST /public/inbound-email/poll — import unread mail from the IMAP mailbox (for a cron). */
const pollMailbox = catchAsync(async (req, res) => {
  const bearer = (req.get('authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1];
  const given = req.validated.query.token || bearer;
  const secrets = [config.inboundEmail.secret, config.cronSecret].filter(Boolean);
  if (!secrets.length || !imapInboxService.isConfigured())
    throw new ApiError(httpStatus.NOT_FOUND, 'IMAP is not configured');
  if (!given || !secrets.some((s) => sameSecret(given, s))) throw new ApiError(httpStatus.UNAUTHORIZED, 'Invalid token');
  res.send(await imapInboxService.checkMailbox());
});

/** Scheduled proposals whose time has come (call from a cron every few minutes): CRON_SECRET as ?token= or Bearer. */
const sendDueProposals = catchAsync(async (req, res) => {
  const bearer = (req.get('authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1];
  const given = req.validated.query.token || bearer;
  if (!config.cronSecret) throw new ApiError(httpStatus.NOT_FOUND, 'Set CRON_SECRET to send scheduled proposals from a cron');
  if (!given || !sameSecret(given, config.cronSecret)) throw new ApiError(httpStatus.UNAUTHORIZED, 'Invalid token');
  const result = await proposalService.sendDueProposals();
  // the same cron keeps the notifications table small (read ones older than 90 days)
  await notificationService.prune().catch(() => {});
  res.send(result);
});

/** POST /public/orders?token= — a website purchase becomes an order (same externalRef twice → the first order). */
const importOrder = catchAsync(async (req, res) => {
  const secret = config.orders.webhookSecret;
  if (!secret) throw new ApiError(httpStatus.NOT_FOUND, 'Order import is not configured');
  if (!sameSecret(req.validated.query.token, secret)) throw new ApiError(httpStatus.UNAUTHORIZED, 'Invalid token');
  const { order, created } = await orderService.importOrder(req.body, requestContext(req));
  res
    .status(created ? httpStatus.CREATED : httpStatus.OK)
    .send({
      id: order.id,
      reference: order.reference,
      externalRef: order.externalRef,
      status: order.status,
      total: order.total,
      created,
    });
});

/** Website shape of an article: absolute image URLs and SEO fallbacks. */
const publicArticle = (req, a, { withContent = false } = {}) => {
  const origin = `${req.protocol}://${req.get('host')}`;
  return {
    id: a.id,
    slug: a.slug,
    title: a.title,
    excerpt: a.excerpt,
    // images uploaded in the editor are stored as /api/v1/media/<id>; make them absolute for the website
    ...(withContent && {
      content: (a.content || '').replace(/\]\(\/api\/v1\/media\//g, `](${origin}/api/v1/media/`),
      contentFormat: 'markdown',
    }),
    coverUrl: a.coverId ? `${origin}/api/v1/media/${a.coverId}` : null,
    coverAlt: a.coverAlt || a.title,
    category: { value: a.category, label: articleCategories.find((c) => c.value === a.category)?.label || a.category },
    tags: a.tags,
    readingMinutes: a.readingMinutes,
    publishedAt: a.publishedAt,
    updatedAt: a.updatedAt,
    seo: { title: a.seoTitle || a.title, description: a.seoDescription || a.excerpt },
  };
};

const listArticles = catchAsync(async (req, res) => {
  const { query } = req.validated;
  const page = await articleService.listPublished(
    pick(query, ['category', 'tag', 'search']),
    pick(query, ['limit', 'page'])
  );
  res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  res.send({ ...page, results: page.results.map((a) => publicArticle(req, a)) });
});

const getArticle = catchAsync(async (req, res) => {
  const article = await articleService.getPublishedBySlug(req.params.slug);
  res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  res.send(publicArticle(req, article, { withContent: true }));
});

/** GET /newsletter/unsubscribe?token= — confirmation page (link in every newsletter email). */
const unsubscribePage = catchAsync(async (req, res) => {
  const token = String(req.query.token || '');
  const sub = /^[a-f0-9]{48}$/.test(token)
    ? await NewsletterSubscription.findOne({ where: { unsubscribeToken: token } })
    : null;
  res.type('html');
  if (!sub) return res.status(httpStatus.NOT_FOUND).send(pages.linkInvalid());
  if (sub.status === 'unsubscribed') return res.send(pages.unsubscribeDone(sub));
  return res.send(pages.unsubscribeConfirm({ email: sub.email, token }));
});

/** POST /newsletter/unsubscribe/one-click?token= — the page's button and mail clients' one-click unsubscribe. */
const unsubscribeOneClick = catchAsync(async (req, res) => {
  const token = String(req.query.token || '');
  res.type('html');
  if (!/^[a-f0-9]{48}$/.test(token)) return res.status(httpStatus.NOT_FOUND).send(pages.linkInvalid());
  try {
    const sub = await newsletterService.publicUnsubscribe({ token }, requestContext(req));
    return res.send(pages.unsubscribeDone(sub));
  } catch (err) {
    return res.status(httpStatus.NOT_FOUND).send(pages.linkInvalid());
  }
});

module.exports = {
  requestDemo,
  submitTicket,
  subscribe,
  unsubscribe,
  unsubscribePage,
  unsubscribeOneClick,
  listBooks,
  getBook,
  listProducts,
  getProduct,
  listBrands,
  listArticles,
  getArticle,
  listInquiryTopics,
  submitInquiry,
  importOrder,
  pollMailbox,
  sendDueProposals,
};

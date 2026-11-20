const express = require('express');
const validate = require('../../middlewares/validate');
const { honeypot } = require('../../middlewares/publicForm');
const { publicFormLimiter } = require('../../middlewares/rateLimiter');
const {
  bookingValidation,
  supportValidation,
  newsletterValidation,
  bookValidation,
  articleValidation,
  inquiryValidation,
  orderValidation,
  productValidation,
} = require('../../validations');
const { publicController: c } = require('../../controllers');

/**
 * Unauthenticated endpoints for the marketing website.
 * Forms are rate-limited per IP and protected by a honeypot field ("website").
 * The site's origin must be listed in CORS_ORIGINS when called from the browser.
 */
const router = express.Router();
const form = [publicFormLimiter, honeypot];

router.post('/demo-requests', form, validate(bookingValidation.requestDemo), c.requestDemo);
router.post('/support-tickets', form, validate(supportValidation.submitTicket), c.submitTicket);
// contact form → inquiry inbox (topic = public inbox key)
router.get('/inquiries/topics', c.listInquiryTopics);
router.post('/inquiries', form, validate(inquiryValidation.submitInquiry), c.submitInquiry);
// IMAP: read the mailbox now (call from a cron every few minutes) — INBOUND_EMAIL_SECRET as ?token= or Bearer, or CRON_SECRET
router
  .route('/inbound-email/poll')
  .get(validate(inquiryValidation.pollMailbox), c.pollMailbox)
  .post(validate(inquiryValidation.pollMailbox), c.pollMailbox);
// website store purchases → orders (King Hydrogen etc.) — protected by ORDERS_WEBHOOK_SECRET, idempotent on externalRef
// scheduled proposals: send the ones that are due (cron every few minutes) — CRON_SECRET as ?token= or Bearer
router
  .route('/proposals/send-due')
  .get(validate(inquiryValidation.pollMailbox), c.sendDueProposals)
  .post(validate(inquiryValidation.pollMailbox), c.sendDueProposals);
router.post('/orders', validate(orderValidation.importOrder), c.importOrder);
router.post('/newsletter/subscribe', form, validate(newsletterValidation.publicSubscribe), c.subscribe);
router.post('/newsletter/unsubscribe', form, validate(newsletterValidation.publicUnsubscribe), c.unsubscribe);
// links from newsletter emails (HTML pages)
router.get('/newsletter/unsubscribe', c.unsubscribePage);
router.post('/newsletter/unsubscribe/one-click', publicFormLimiter, c.unsubscribeOneClick);

router.get('/books', c.listBooks);
router.get('/books/:slug', validate(bookValidation.getPublicBook), c.getBook);

// product catalog: published products only
router.get('/brands', c.listBrands);
router.get('/products', validate(productValidation.getPublicProducts), c.listProducts);
router.get('/products/:slug', validate(productValidation.getPublicProduct), c.getProduct);

router.get('/articles', validate(articleValidation.getPublicArticles), c.listArticles);
router.get('/articles/:slug', validate(articleValidation.getPublicArticle), c.getArticle);

module.exports = router;

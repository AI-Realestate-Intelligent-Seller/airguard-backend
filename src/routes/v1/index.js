const express = require('express');
const healthRoute = require('./health.route');
const authRoute = require('./auth.route');
const metaRoute = require('./meta.route');
const userRoute = require('./user.route');
const roleRoute = require('./role.route');
const activityRoute = require('./activity.route');
const contactRoute = require('./contact.route');
const bookingRoute = require('./booking.route');
const supportRoute = require('./support.route');
const newsletterRoute = require('./newsletter.route');
const bookRoute = require('./book.route');
const articleRoute = require('./article.route');
const inquiryRoute = require('./inquiry.route');
const orderRoute = require('./order.route');
const productRoute = require('./product.route');
const dealRoute = require('./deal.route');
const leadRoute = require('./lead.route');
const adminRoute = require('./admin.route');
const notificationRoute = require('./notification.route');
const mediaRoute = require('./media.route');
const publicRoute = require('./public.route');
const searchRoute = require('./search.route');
const docsRoute = require('./docs.route');

const router = express.Router();

/**
 * Register each module's router here.
 * New module checklist: migration → model → service → validation → controller → route
 * (+ permissions in config/permissions.js)
 */
const defaultRoutes = [
  { path: '/health', route: healthRoute },
  { path: '/auth', route: authRoute },
  { path: '/meta', route: metaRoute },
  { path: '/users', route: userRoute },
  { path: '/roles', route: roleRoute },
  { path: '/activity', route: activityRoute },
  { path: '/contacts', route: contactRoute },
  { path: '/bookings', route: bookingRoute },
  { path: '/support/tickets', route: supportRoute },
  { path: '/newsletter', route: newsletterRoute },
  { path: '/books', route: bookRoute },
  { path: '/articles', route: articleRoute },
  { path: '/inquiries', route: inquiryRoute },
  { path: '/orders', route: orderRoute },
  { path: '/products', route: productRoute },
  { path: '/deals', route: dealRoute },
  { path: '/leads', route: leadRoute },
  { path: '/admin', route: adminRoute },
  { path: '/notifications', route: notificationRoute },
  { path: '/media', route: mediaRoute },
  { path: '/public', route: publicRoute },
  { path: '/search', route: searchRoute },
  { path: '/docs', route: docsRoute },
];

defaultRoutes.forEach(({ path, route }) => router.use(path, route));

router.defaultRoutes = defaultRoutes; // for the docs coverage test

module.exports = router;

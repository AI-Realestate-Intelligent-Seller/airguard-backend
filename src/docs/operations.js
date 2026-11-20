/**
 * Every API operation, for the OpenAPI spec. Request schemas come from src/validations,
 * so they always match what the API enforces. tests/integration/docs.test.js fails if a
 * route exists without an entry here.
 *
 * auth: false = public · true = any signed-in user · 'module:action' = permission required
 */
const v = require('../validations');

const op = (method, path, tag, summary, extra = {}) => ({ method, path, tag, summary, auth: true, ...extra });

module.exports = [
  // ---- system
  op('get', '/health', 'System', 'API and database status', { auth: false }),
  op('get', '/search', 'System', 'Global search across records you can read (⌘K)', { validation: v.miscValidation.search }),
  op('get', '/meta', 'System', 'Option lists for the CRM (statuses, brands, permission catalogue)'),
  op('get', '/meta/staff', 'System', 'Active staff for owner / assignee pickers', { validation: v.miscValidation.getStaff }),

  // ---- auth
  op('post', '/auth/login', 'Auth', 'Sign in. Returns tokens, or a 2FA challenge when two-step verification is on', {
    auth: false,
    validation: v.authValidation.login,
  }),
  op('post', '/auth/login/verify', 'Auth', 'Second sign-in step: verify the 2FA code', {
    auth: false,
    validation: v.authValidation.verifyLogin,
  }),
  op('post', '/auth/login/send-code', 'Auth', 'Email a sign-in code for a 2FA challenge (resend / use email instead)', {
    auth: false,
    validation: v.authValidation.sendLoginCode,
  }),
  op(
    'post',
    '/auth/forgot-password',
    'Auth',
    'Forgot password: email a 6-digit reset code (same answer whether or not the account exists)',
    { auth: false, validation: v.authValidation.forgotPassword }
  ),
  op('post', '/auth/forgot-password/verify', 'Auth', 'Exchange the emailed code for a short-lived reset token', {
    auth: false,
    validation: v.authValidation.verifyResetCode,
  }),
  op(
    'post',
    '/auth/reset-password',
    'Auth',
    'Set a new password with the reset token (must differ from the current one; signs out every session)',
    { auth: false, validation: v.authValidation.resetPassword, status: 204 }
  ),
  op('post', '/auth/logout', 'Auth', 'Sign out (revokes the refresh token)', {
    auth: false,
    validation: v.authValidation.logout,
    status: 204,
  }),
  op('post', '/auth/refresh-tokens', 'Auth', 'Rotate tokens with a refresh token', {
    auth: false,
    validation: v.authValidation.refreshTokens,
  }),
  op('get', '/auth/me', 'Auth', 'The signed-in user with role and permissions'),
  op('patch', '/auth/me', 'Auth', 'Update my profile', { validation: v.authValidation.updateMe }),
  op('put', '/auth/me/avatar', 'Auth', 'Upload my profile picture', { upload: true }),
  op('delete', '/auth/me/avatar', 'Auth', 'Remove my profile picture'),
  op(
    'post',
    '/auth/change-password',
    'Auth',
    'Change my password (must differ from the current one; signs out other sessions)',
    { validation: v.authValidation.changePassword, status: 204 }
  ),
  op('get', '/auth/2fa', 'Two-step verification', 'My two-step verification status'),
  op('post', '/auth/2fa/totp/setup', 'Two-step verification', 'Start authenticator app setup (secret + QR code)'),
  op('post', '/auth/2fa/totp/confirm', 'Two-step verification', 'Confirm the authenticator app with its first code', {
    validation: v.authValidation.confirmCode,
  }),
  op('post', '/auth/2fa/email/send-code', 'Two-step verification', 'Email a code to turn on email codes'),
  op('post', '/auth/2fa/email/confirm', 'Two-step verification', 'Confirm email codes', {
    validation: v.authValidation.confirmCode,
  }),
  op('post', '/auth/2fa/:method/disable', 'Two-step verification', 'Turn a method off (needs the current password)', {
    validation: v.authValidation.disableTwoFactor,
  }),

  // ---- users & roles
  op('get', '/users', 'Users', 'List team members', { auth: 'users:read', validation: v.userValidation.getUsers }),
  op('post', '/users', 'Users', 'Create a team member', {
    auth: 'users:create',
    validation: v.userValidation.createUser,
    status: 201,
  }),
  op('get', '/users/stats', 'Users', 'Team counts', { auth: 'users:read' }),
  op('get', '/users/:userId', 'Users', 'User details', { auth: 'users:read', validation: v.userValidation.getUser }),
  op('patch', '/users/:userId', 'Users', 'Update profile fields', {
    auth: 'users:update',
    validation: v.userValidation.updateUser,
  }),
  op('delete', '/users/:userId', 'Users', 'Delete a user', {
    auth: 'users:delete',
    validation: v.userValidation.deleteUser,
    status: 204,
  }),
  op('patch', '/users/:userId/role', 'Users', 'Change role', {
    auth: 'users:update',
    validation: v.userValidation.changeRole,
  }),
  op('patch', '/users/:userId/status', 'Users', 'Activate / deactivate', {
    auth: 'users:update',
    validation: v.userValidation.setStatus,
  }),
  op('post', '/users/:userId/reset-password', 'Users', 'Set a new password (signs them out)', {
    auth: 'users:update',
    validation: v.userValidation.resetPassword,
    status: 204,
  }),
  op('post', '/users/:userId/reset-2fa', 'Users', 'Turn off their two-step verification (lost phone)', {
    auth: 'users:update',
    validation: v.userValidation.revokeSessions,
  }),
  op('post', '/users/:userId/revoke-sessions', 'Users', 'Sign them out everywhere', {
    auth: 'users:update',
    validation: v.userValidation.revokeSessions,
  }),
  op('get', '/users/:userId/activity', 'Users', "A user's activity", {
    auth: 'users:read',
    validation: v.userValidation.getUserActivity,
  }),
  op('get', '/roles', 'Roles', 'List roles with user counts'),
  op('post', '/roles', 'Roles', 'Create a custom role', {
    auth: 'roles:manage',
    validation: v.roleValidation.createRole,
    status: 201,
  }),
  op('get', '/roles/permissions', 'Roles', 'Permission catalogue'),
  op('get', '/roles/:roleId', 'Roles', 'Role details', { validation: v.roleValidation.getRole }),
  op('patch', '/roles/:roleId', 'Roles', 'Update a role', { auth: 'roles:manage', validation: v.roleValidation.updateRole }),
  op('delete', '/roles/:roleId', 'Roles', 'Delete a custom role', {
    auth: 'roles:manage',
    validation: v.roleValidation.deleteRole,
    status: 204,
  }),
  op('get', '/activity', 'Activity', 'Audit trail', { auth: 'activity:read', validation: v.activityValidation.getActivity }),

  // ---- customers
  op('get', '/contacts', 'Customers', 'Search contacts', {
    auth: 'customers:read',
    validation: v.contactValidation.getContacts,
  }),
  op('post', '/contacts', 'Customers', 'Create a contact', {
    auth: 'customers:create',
    validation: v.contactValidation.createContact,
    status: 201,
  }),
  op('get', '/contacts/:contactId', 'Customers', 'Contact with counts', {
    auth: 'customers:read',
    validation: v.contactValidation.getContact,
  }),
  op('patch', '/contacts/:contactId', 'Customers', 'Update a contact', {
    auth: 'customers:update',
    validation: v.contactValidation.updateContact,
  }),

  // ---- demo bookings
  op('get', '/bookings', 'Demo bookings', 'List demos', { auth: 'demos:read', validation: v.bookingValidation.getBookings }),
  op(
    'post',
    '/bookings',
    'Demo bookings',
    'Log a demo (members: customers, staff and team invited by email, or a single contactId / inline contact)',
    { auth: 'demos:create', validation: v.bookingValidation.createBooking, status: 201 }
  ),
  op('get', '/bookings/stats', 'Demo bookings', 'Demo KPIs', { auth: 'demos:read' }),
  op('get', '/bookings/agenda', 'Demo bookings', 'Scheduled demos in a date range', {
    auth: 'demos:read',
    validation: v.bookingValidation.getAgenda,
  }),
  op('get', '/bookings/:bookingId', 'Demo bookings', 'Demo details', {
    auth: 'demos:read',
    validation: v.bookingValidation.getBooking,
  }),
  op('patch', '/bookings/:bookingId', 'Demo bookings', 'Update details', {
    auth: 'demos:update',
    validation: v.bookingValidation.updateBooking,
  }),
  op('delete', '/bookings/:bookingId', 'Demo bookings', 'Delete a demo', {
    auth: 'demos:delete',
    validation: v.bookingValidation.deleteBooking,
    status: 204,
  }),
  op(
    'post',
    '/bookings/:bookingId/schedule',
    'Demo bookings',
    'Schedule / reschedule (emails the customer unless notifyCustomer=false)',
    { auth: 'demos:update', validation: v.bookingValidation.scheduleBooking }
  ),
  op(
    'put',
    '/bookings/:bookingId/members',
    'Demo bookings',
    'Replace the members (customers, staff, team invited by email); newly added people get the invite',
    { auth: 'demos:update', validation: v.bookingValidation.updateMembers }
  ),
  op('patch', '/bookings/:bookingId/owner', 'Demo bookings', 'Assign an owner (others need demos:assign)', {
    auth: 'demos:update',
    validation: v.bookingValidation.assignBooking,
  }),
  op('post', '/bookings/:bookingId/transition', 'Demo bookings', 'complete · no_show · cancel · reopen', {
    auth: 'demos:update',
    validation: v.bookingValidation.transitionBooking,
  }),
  op('get', '/bookings/:bookingId/activity', 'Demo bookings', 'History', {
    auth: 'demos:read',
    validation: v.bookingValidation.getBookingActivity,
  }),

  // ---- support
  op('get', '/support/tickets', 'Customer support', 'Ticket queue', {
    auth: 'support:read',
    validation: v.supportValidation.getTickets,
  }),
  op('post', '/support/tickets', 'Customer support', 'Open a ticket', {
    auth: 'support:create',
    validation: v.supportValidation.createTicket,
    status: 201,
  }),
  op('get', '/support/tickets/stats', 'Customer support', 'Support KPIs', { auth: 'support:read' }),
  op('get', '/support/tickets/:ticketId', 'Customer support', 'Ticket with conversation', {
    auth: 'support:read',
    validation: v.supportValidation.getTicket,
  }),
  op('patch', '/support/tickets/:ticketId', 'Customer support', 'Update subject / product / priority / topic', {
    auth: 'support:update',
    validation: v.supportValidation.updateTicket,
  }),
  op('delete', '/support/tickets/:ticketId', 'Customer support', 'Delete a ticket', {
    auth: 'support:delete',
    validation: v.supportValidation.deleteTicket,
    status: 204,
  }),
  op('patch', '/support/tickets/:ticketId/assignee', 'Customer support', 'Assign (others need support:assign)', {
    auth: 'support:update',
    validation: v.supportValidation.assignTicket,
  }),
  op('patch', '/support/tickets/:ticketId/status', 'Customer support', 'Change status', {
    auth: 'support:update',
    validation: v.supportValidation.setStatus,
  }),
  op(
    'post',
    '/support/tickets/:ticketId/messages',
    'Customer support',
    'Reply (emailed), internal note, or log a customer message',
    { auth: 'support:update', validation: v.supportValidation.addMessage, status: 201 }
  ),
  op('get', '/support/tickets/:ticketId/activity', 'Customer support', 'History', {
    auth: 'support:read',
    validation: v.supportValidation.getTicketActivity,
  }),

  // ---- newsletter
  op('get', '/newsletter/stats', 'Newsletter', 'Totals and daily growth', {
    auth: 'newsletter:read',
    validation: v.newsletterValidation.getStats,
  }),
  op('get', '/newsletter/subscribers', 'Newsletter', 'List subscribers', {
    auth: 'newsletter:read',
    validation: v.newsletterValidation.getSubscribers,
  }),
  op('post', '/newsletter/subscribers', 'Newsletter', 'Add a subscriber', {
    auth: 'newsletter:create',
    validation: v.newsletterValidation.addSubscriber,
    status: 201,
  }),
  op('post', '/newsletter/subscribers/bulk-delete', 'Newsletter', 'Erase several subscribers (multi-select)', {
    auth: 'newsletter:delete',
    validation: v.newsletterValidation.deleteSubscribers,
  }),
  op('get', '/newsletter/subscribers/export', 'Newsletter', 'CSV export', {
    auth: 'newsletter:read',
    validation: v.newsletterValidation.exportSubscribers,
    produces: 'text/csv',
  }),
  op('patch', '/newsletter/subscribers/:subscriberId', 'Newsletter', 'Update a subscriber', {
    auth: 'newsletter:update',
    validation: v.newsletterValidation.updateSubscriber,
  }),
  op('delete', '/newsletter/subscribers/:subscriberId', 'Newsletter', 'Erase permanently', {
    auth: 'newsletter:delete',
    validation: v.newsletterValidation.deleteSubscriber,
    status: 204,
  }),
  op('patch', '/newsletter/subscribers/:subscriberId/status', 'Newsletter', 'Unsubscribe / resubscribe', {
    auth: 'newsletter:update',
    validation: v.newsletterValidation.setStatus,
  }),

  // ---- inquiry inbox
  op('get', '/inquiries/inboxes', 'Inquiry inbox', 'Inboxes with their teams and live counts (+ inbound email status)', {
    auth: 'inquiries:read',
    validation: v.inquiryValidation.getInboxes,
  }),
  op('post', '/inquiries/inboxes', 'Inquiry inbox', 'Create an inbox', {
    auth: 'inquiries:manage',
    validation: v.inquiryValidation.createInbox,
    status: 201,
  }),
  op(
    'post',
    '/inquiries/inboxes/check-email',
    'Inquiry inbox',
    'Check the IMAP mailbox now → { checked, created, replies, duplicates, skipped, failed, remaining }',
    { auth: 'inquiries:manage' }
  ),
  op('patch', '/inquiries/inboxes/:inboxId', 'Inquiry inbox', 'Inbox settings, team (memberIds) and auto-assign', {
    auth: 'inquiries:manage',
    validation: v.inquiryValidation.updateInbox,
  }),
  op(
    'get',
    '/inquiries',
    'Inquiry inbox',
    'List inquiries (inbox=key, status=open, assigneeId=me|unassigned, followUp=due …)',
    { auth: 'inquiries:read', validation: v.inquiryValidation.getInquiries }
  ),
  op('post', '/inquiries', 'Inquiry inbox', 'Log an inquiry (assigneeId "auto" = inbox team rotation)', {
    auth: 'inquiries:create',
    validation: v.inquiryValidation.createInquiry,
    status: 201,
  }),
  op('get', '/inquiries/stats', 'Inquiry inbox', 'KPIs for one inbox (inbox=key) or all', {
    auth: 'inquiries:read',
    validation: v.inquiryValidation.getStats,
  }),
  op('get', '/inquiries/:inquiryId', 'Inquiry inbox', 'Inquiry with its conversation', {
    auth: 'inquiries:read',
    validation: v.inquiryValidation.getInquiry,
  }),
  op('patch', '/inquiries/:inquiryId', 'Inquiry inbox', 'Update details, follow-up date or move to another inbox', {
    auth: 'inquiries:update',
    validation: v.inquiryValidation.updateInquiry,
  }),
  op('delete', '/inquiries/:inquiryId', 'Inquiry inbox', 'Delete an inquiry', {
    auth: 'inquiries:delete',
    validation: v.inquiryValidation.deleteInquiry,
    status: 204,
  }),
  op('patch', '/inquiries/:inquiryId/assignee', 'Inquiry inbox', 'Assign (others need inquiries:assign)', {
    auth: 'inquiries:update',
    validation: v.inquiryValidation.assignInquiry,
  }),
  op('patch', '/inquiries/:inquiryId/status', 'Inquiry inbox', 'Change status', {
    auth: 'inquiries:update',
    validation: v.inquiryValidation.setStatus,
  }),
  op(
    'post',
    '/inquiries/:inquiryId/messages',
    'Inquiry inbox',
    'Reply (emailed, with optional cc / bcc), internal note or logged customer message',
    { auth: 'inquiries:update', validation: v.inquiryValidation.addMessage, status: 201 }
  ),
  op(
    'get',
    '/inquiries/:inquiryId/attachments/:attachmentId',
    'Inquiry inbox',
    'Download a file from a received email (always as an attachment)',
    { auth: 'inquiries:read', validation: v.inquiryValidation.getAttachment }
  ),
  op('get', '/inquiries/:inquiryId/activity', 'Inquiry inbox', 'History', {
    auth: 'inquiries:read',
    validation: v.inquiryValidation.getInquiryActivity,
  }),

  // ---- orders & deliveries
  op(
    'get',
    '/orders',
    'Orders',
    'List orders (status=open|to_ship|in_transit|…, paymentStatus=due|…, brand, ownerId=me|unassigned …)',
    { auth: 'orders:read', validation: v.orderValidation.getOrders }
  ),
  op(
    'post',
    '/orders',
    'Orders',
    'Record an order (customer, items, payment, shipping address; inquiryId / bookingId link where it came from)',
    { auth: 'orders:create', validation: v.orderValidation.createOrder, status: 201 }
  ),
  op(
    'get',
    '/orders/stats',
    'Orders',
    'KPIs: to confirm, to ship, in transit, delivered (30 days), payment due, revenue this month',
    { auth: 'orders:read' }
  ),
  op('get', '/orders/:orderId', 'Orders', 'Order with items, shipments and fulfilment summary', {
    auth: 'orders:read',
    validation: v.orderValidation.getOrder,
  }),
  op('patch', '/orders/:orderId', 'Orders', 'Update items (keep ids), money, address, notes or owner', {
    auth: 'orders:update',
    validation: v.orderValidation.updateOrder,
  }),
  op('delete', '/orders/:orderId', 'Orders', 'Delete an order', {
    auth: 'orders:delete',
    validation: v.orderValidation.deleteOrder,
    status: 204,
  }),
  op('post', '/orders/:orderId/status', 'Orders', 'Change status (confirm / cancel can email the customer)', {
    auth: 'orders:update',
    validation: v.orderValidation.setStatus,
  }),
  op('patch', '/orders/:orderId/payment', 'Orders', 'Record the amount paid, method or a refund', {
    auth: 'orders:update',
    validation: v.orderValidation.updatePayment,
  }),
  op('get', '/orders/:orderId/activity', 'Orders', 'History', {
    auth: 'orders:read',
    validation: v.orderValidation.getOrderActivity,
  }),
  op(
    'post',
    '/orders/:orderId/shipments',
    'Orders',
    'Add a shipment with tracking (items default to everything not shipped yet)',
    { auth: 'orders:update', validation: v.orderValidation.addShipment, status: 201 }
  ),
  op(
    'patch',
    '/orders/:orderId/shipments/:shipmentId',
    'Orders',
    'Update tracking or shipment status; the order status follows',
    { auth: 'orders:update', validation: v.orderValidation.updateShipment }
  ),
  op('delete', '/orders/:orderId/shipments/:shipmentId', 'Orders', 'Remove a shipment', {
    auth: 'orders:update',
    validation: v.orderValidation.deleteShipment,
  }),

  // ---- articles
  op(
    'get',
    '/articles',
    'Articles',
    'List articles (+ counts). status=scheduled lists published articles with a future date',
    { auth: 'articles:read', validation: v.articleValidation.getArticles }
  ),
  op('post', '/articles', 'Articles', 'Start an article (draft)', {
    auth: 'articles:create',
    validation: v.articleValidation.createArticle,
    status: 201,
  }),
  op('get', '/articles/tags', 'Articles', 'Tags in use, most used first', { auth: 'articles:read' }),
  op('get', '/articles/:articleId', 'Articles', 'Article with its Markdown content', {
    auth: 'articles:read',
    validation: v.articleValidation.getArticle,
  }),
  op('patch', '/articles/:articleId', 'Articles', 'Update an article', {
    auth: 'articles:update',
    validation: v.articleValidation.updateArticle,
  }),
  op('delete', '/articles/:articleId', 'Articles', 'Delete (must be unpublished)', {
    auth: 'articles:delete',
    validation: v.articleValidation.deleteArticle,
    status: 204,
  }),
  op(
    'patch',
    '/articles/:articleId/status',
    'Articles',
    'Publish (now or scheduled with publishedAt) / unpublish / archive',
    { auth: 'articles:publish', validation: v.articleValidation.setStatus }
  ),
  op('get', '/articles/:articleId/activity', 'Articles', 'History', {
    auth: 'articles:read',
    validation: v.articleValidation.getArticleActivity,
  }),

  // ---- product catalog
  op('get', '/products', 'Product catalog', 'List products (+ counts); filter by brand, status, type', {
    auth: 'products:read',
    validation: v.productValidation.getProducts,
  }),
  op('post', '/products', 'Product catalog', 'Add a product (draft) with its images', {
    auth: 'products:create',
    validation: v.productValidation.createProduct,
    status: 201,
  }),
  op('put', '/products/order', 'Product catalog', 'Save the display order of one brand', {
    auth: 'products:update',
    validation: v.productValidation.reorderProducts,
  }),
  op('get', '/products/brands', 'Product catalog', 'Brands with product counts', { auth: 'products:read' }),
  op('patch', '/products/brands/:brandId', 'Product catalog', 'Update a brand', {
    auth: 'products:update',
    validation: v.productValidation.updateBrand,
  }),
  op('get', '/products/:productId', 'Product catalog', 'Product details with images', {
    auth: 'products:read',
    validation: v.productValidation.getProduct,
  }),
  op('patch', '/products/:productId', 'Product catalog', 'Update a product (images = whole gallery in order)', {
    auth: 'products:update',
    validation: v.productValidation.updateProduct,
  }),
  op('delete', '/products/:productId', 'Product catalog', 'Delete (must be unpublished and not on any order)', {
    auth: 'products:delete',
    validation: v.productValidation.deleteProduct,
    status: 204,
  }),
  op('patch', '/products/:productId/status', 'Product catalog', 'Publish / unpublish / archive', {
    auth: 'products:publish',
    validation: v.productValidation.setStatus,
  }),
  op('get', '/products/:productId/activity', 'Product catalog', 'History', {
    auth: 'products:read',
    validation: v.productValidation.getProductActivity,
  }),

  // ---- sales pipeline
  op('get', '/deals', 'Sales pipeline', 'List deals (only your own without sales:assign); filter by stage, brand, owner, source', {
    auth: 'sales:read',
    validation: v.dealValidation.getDeals,
  }),
  op('post', '/deals', 'Sales pipeline', 'Add a deal (optionally from an inquiry or demo)', {
    auth: 'sales:create',
    validation: v.dealValidation.createDeal,
    status: 201,
  }),
  op('get', '/deals/stats', 'Sales pipeline', 'Pipeline value by stage, won this month, win rate, overdue follow-ups', {
    auth: 'sales:read',
  }),
  op('get', '/deals/:dealId', 'Sales pipeline', 'Deal details with products and links', {
    auth: 'sales:read',
    validation: v.dealValidation.getDeal,
  }),
  op('patch', '/deals/:dealId', 'Sales pipeline', 'Update a deal; reassigning needs sales:assign; linking a demo moves it to Demo scheduled', {
    auth: 'sales:update',
    validation: v.dealValidation.updateDeal,
  }),
  op('delete', '/deals/:dealId', 'Sales pipeline', 'Delete a deal', {
    auth: 'sales:delete',
    validation: v.dealValidation.deleteDeal,
    status: 204,
  }),
  op('post', '/deals/:dealId/stage', 'Sales pipeline', 'Move to a stage, win, lose (with a reason) or reopen', {
    auth: 'sales:update',
    validation: v.dealValidation.setStage,
  }),
  op('get', '/deals/:dealId/activity', 'Sales pipeline', 'History', {
    auth: 'sales:read',
    validation: v.dealValidation.getDealActivity,
  }),

  op('get', '/deals/:dealId/proposals', 'Sales pipeline', "A deal's proposals (sent, scheduled, drafts)", {
    auth: 'sales:read',
    validation: v.dealValidation.listProposals,
  }),
  op('post', '/deals/:dealId/proposals', 'Sales pipeline', 'Write a proposal: send now, schedule (sendAt) or save a draft', {
    auth: 'sales:update',
    validation: v.dealValidation.createProposal,
    status: 201,
  }),
  op('post', '/deals/:dealId/proposals/files', 'Sales pipeline', 'Upload a file to attach (multipart "file", ≤ 4 MB)', {
    auth: 'sales:update',
    validation: v.dealValidation.uploadProposalFile,
    status: 201,
  }),
  op('get', '/deals/:dealId/proposals/files/:fileId', 'Sales pipeline', 'Download an attachment', {
    auth: 'sales:read',
    validation: v.dealValidation.getProposalFile,
  }),
  op('patch', '/deals/:dealId/proposals/:proposalId', 'Sales pipeline', 'Edit, reschedule or send a draft / scheduled / failed proposal', {
    auth: 'sales:update',
    validation: v.dealValidation.updateProposal,
  }),
  op('delete', '/deals/:dealId/proposals/:proposalId', 'Sales pipeline', 'Delete an unsent proposal', {
    auth: 'sales:update',
    validation: v.dealValidation.proposalAction,
    status: 204,
  }),
  op('post', '/deals/:dealId/proposals/:proposalId/send', 'Sales pipeline', 'Send now', {
    auth: 'sales:update',
    validation: v.dealValidation.proposalAction,
  }),
  op('post', '/deals/:dealId/proposals/:proposalId/cancel', 'Sales pipeline', 'Cancel a scheduled send (back to draft)', {
    auth: 'sales:update',
    validation: v.dealValidation.proposalAction,
  }),

  // ---- notifications (always the signed-in person's own)
  op('get', '/notifications', 'Notifications', 'Your notifications (+ unreadCount); since = only newer ones', {
    validation: v.notificationValidation.getNotifications,
  }),
  op('get', '/notifications/unread-count', 'Notifications', 'How many are unread'),
  op('get', '/notifications/stream', 'Notifications', 'Live stream (server-sent events): hello, notification, count, reconnect'),
  op('post', '/notifications/read', 'Notifications', 'Mark some (ids) or all as read, or unread again (read: false)', {
    validation: v.notificationValidation.markRead,
  }),
  op('post', '/notifications/delete', 'Notifications', 'Delete some (ids) or every read one (read: true)', {
    validation: v.notificationValidation.deleteNotifications,
  }),
  op('get', '/notifications/preferences', 'Notifications', 'Muted categories, toasts, sound, desktop alerts'),
  op('patch', '/notifications/preferences', 'Notifications', 'Change your notification preferences', {
    validation: v.notificationValidation.updatePreferences,
  }),

  // ---- admin dashboard
  op('get', '/admin/overview', 'Admin dashboard', 'Everything at a glance for a period (7/30/90/365 days): sales, pipeline, leads, inquiries, team (Super Admin only)', {
    auth: '*',
    validation: v.adminValidation.getOverview,
  }),

  // ---- marketing leads
  op('get', '/leads', 'Leads', 'List leads; filter by status, brand, source, owner', {
    auth: 'leads:read',
    validation: v.leadValidation.getLeads,
  }),
  op('post', '/leads', 'Leads', 'Add a lead', { auth: 'leads:create', validation: v.leadValidation.createLead, status: 201 }),
  op('post', '/leads/bulk-delete', 'Leads', 'Delete several leads (multi-select)', {
    auth: 'leads:delete',
    validation: v.leadValidation.deleteLeads,
  }),
  op('post', '/leads/import', 'Leads', 'Import leads from CSV rows (parsed in the CRM); skips duplicates', {
    auth: 'leads:create',
    validation: v.leadValidation.importLeads,
  }),
  op('get', '/leads/stats', 'Leads', 'Leads by status and sent to sales this month', { auth: 'leads:read' }),
  op('get', '/leads/:leadId', 'Leads', 'Lead details', { auth: 'leads:read', validation: v.leadValidation.getLead }),
  op('patch', '/leads/:leadId', 'Leads', 'Update a lead, its owner or status', {
    auth: 'leads:update',
    validation: v.leadValidation.updateLead,
  }),
  op('delete', '/leads/:leadId', 'Leads', 'Delete a lead', {
    auth: 'leads:delete',
    validation: v.leadValidation.deleteLead,
    status: 204,
  }),
  op('post', '/leads/:leadId/convert', 'Leads', 'Send to sales: open a deal at Qualified', {
    auth: 'leads:update',
    validation: v.leadValidation.convertLead,
    status: 201,
  }),
  op('get', '/leads/:leadId/activity', 'Leads', 'History', {
    auth: 'leads:read',
    validation: v.leadValidation.getLeadActivity,
  }),

  // ---- bookstore & media
  op('get', '/books', 'Bookstore', 'List books (+ counts)', { auth: 'books:read', validation: v.bookValidation.getBooks }),
  op('post', '/books', 'Bookstore', 'Add a book (draft)', {
    auth: 'books:create',
    validation: v.bookValidation.createBook,
    status: 201,
  }),
  op('put', '/books/order', 'Bookstore', 'Save display order', {
    auth: 'books:update',
    validation: v.bookValidation.reorderBooks,
  }),
  op('get', '/books/:bookId', 'Bookstore', 'Book details', { auth: 'books:read', validation: v.bookValidation.getBook }),
  op('patch', '/books/:bookId', 'Bookstore', 'Update a book', {
    auth: 'books:update',
    validation: v.bookValidation.updateBook,
  }),
  op('delete', '/books/:bookId', 'Bookstore', 'Delete (must be unpublished)', {
    auth: 'books:delete',
    validation: v.bookValidation.deleteBook,
    status: 204,
  }),
  op('patch', '/books/:bookId/status', 'Bookstore', 'Publish / unpublish / archive', {
    auth: 'books:publish',
    validation: v.bookValidation.setStatus,
  }),
  op('get', '/books/:bookId/activity', 'Bookstore', 'History', {
    auth: 'books:read',
    validation: v.bookValidation.getBookActivity,
  }),
  op('post', '/media', 'Media', 'Upload an image (JPG/PNG/WebP/AVIF/GIF, ≤ 4 MB)', { upload: true, status: 201 }),
  op('get', '/media/:mediaId', 'Media', 'Serve an image (public, cached)', {
    auth: false,
    validation: v.miscValidation.getMedia,
    produces: 'image/*',
  }),

  // ---- public website
  op('post', '/public/demo-requests', 'Public website', 'Book a demo form', {
    auth: false,
    validation: v.bookingValidation.requestDemo,
    status: 201,
  }),
  op('post', '/public/support-tickets', 'Public website', 'Support form', {
    auth: false,
    validation: v.supportValidation.submitTicket,
    status: 201,
  }),
  op('post', '/public/newsletter/subscribe', 'Public website', 'Newsletter sign-up (idempotent)', {
    auth: false,
    validation: v.newsletterValidation.publicSubscribe,
  }),
  op('post', '/public/newsletter/unsubscribe', 'Public website', 'Unsubscribe with a token (JSON)', {
    auth: false,
    validation: v.newsletterValidation.publicUnsubscribe,
  }),
  op('get', '/public/newsletter/unsubscribe', 'Public website', 'Unsubscribe confirmation page (HTML, linked from emails)', {
    auth: false,
    validation: v.miscValidation.unsubscribePage,
    produces: 'text/html',
  }),
  op('post', '/public/newsletter/unsubscribe/one-click', 'Public website', 'One-click unsubscribe (RFC 8058, HTML)', {
    auth: false,
    validation: v.miscValidation.unsubscribePage,
    produces: 'text/html',
  }),
  op('get', '/public/books', 'Public website', 'Published books in display order', { auth: false }),
  op('get', '/public/books/:slug', 'Public website', 'One published book', {
    auth: false,
    validation: v.bookValidation.getPublicBook,
  }),
  op('get', '/public/proposals/send-due', 'Public website', 'Cron: send scheduled proposals that are due (CRON_SECRET)', {
    auth: false,
    validation: v.inquiryValidation.pollMailbox,
  }),
  op('post', '/public/proposals/send-due', 'Public website', 'Cron: send scheduled proposals that are due (CRON_SECRET)', {
    auth: false,
    validation: v.inquiryValidation.pollMailbox,
  }),
  op('get', '/public/brands', 'Public website', 'Brands with their number of published products', { auth: false }),
  op('get', '/public/products', 'Public website', 'Published products (optionally one brand) in display order', {
    auth: false,
    validation: v.productValidation.getPublicProducts,
  }),
  op('get', '/public/products/:slug', 'Public website', 'One published product with its images', {
    auth: false,
    validation: v.productValidation.getPublicProduct,
  }),
  op('get', '/public/inquiries/topics', 'Public website', 'Inquiry topics the contact form can use (public inboxes)', {
    auth: false,
  }),
  op('post', '/public/inquiries', 'Public website', 'Contact form → inquiry inbox (inbox = topic key)', {
    auth: false,
    validation: v.inquiryValidation.submitInquiry,
    status: 201,
  }),
  op(
    'post',
    '/public/orders',
    'Public website',
    'Website purchase → order (idempotent on externalRef); needs ?token=ORDERS_WEBHOOK_SECRET',
    { auth: false, validation: v.orderValidation.importOrder, status: 201 }
  ),
  op(
    'get',
    '/public/inbound-email/poll',
    'Public website',
    'IMAP: import unread mail from the mailbox now (for a cron); ?token=INBOUND_EMAIL_SECRET or Bearer CRON_SECRET',
    { auth: false, validation: v.inquiryValidation.pollMailbox }
  ),
  op('post', '/public/inbound-email/poll', 'Public website', 'Same as GET (for schedulers that POST)', {
    auth: false,
    validation: v.inquiryValidation.pollMailbox,
  }),
  op('get', '/public/articles', 'Public website', 'Live articles, newest first (filter by category or tag)', {
    auth: false,
    validation: v.articleValidation.getPublicArticles,
  }),
  op('get', '/public/articles/:slug', 'Public website', 'One live article with its Markdown content', {
    auth: false,
    validation: v.articleValidation.getPublicArticle,
  }),
];

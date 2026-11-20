const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { inquiryValidation: v } = require('../../validations');
const { inquiryController: c } = require('../../controllers');

const router = express.Router();

// inboxes (listing for everyone with access; settings and teams need inquiries:manage)
router
  .route('/inboxes')
  .get(auth('inquiries:read'), validate(v.getInboxes), c.getInboxes)
  .post(auth('inquiries:manage'), validate(v.createInbox), c.createInbox);
router.post('/inboxes/check-email', auth('inquiries:manage'), c.checkEmail);
router.patch('/inboxes/:inboxId', auth('inquiries:manage'), validate(v.updateInbox), c.updateInbox);

router
  .route('/')
  .get(auth('inquiries:read'), validate(v.getInquiries), c.getInquiries)
  .post(auth('inquiries:create'), validate(v.createInquiry), c.createInquiry);
router.get('/stats', auth('inquiries:read'), validate(v.getStats), c.getStats);

router
  .route('/:inquiryId')
  .get(auth('inquiries:read'), validate(v.getInquiry), c.getInquiry)
  .patch(auth('inquiries:update'), validate(v.updateInquiry), c.updateInquiry)
  .delete(auth('inquiries:delete'), validate(v.deleteInquiry), c.deleteInquiry);

// assigning to someone else additionally needs inquiries:assign (checked in the service)
router.patch('/:inquiryId/assignee', auth('inquiries:update'), validate(v.assignInquiry), c.assignInquiry);
router.patch('/:inquiryId/status', auth('inquiries:update'), validate(v.setStatus), c.setStatus);
router.post('/:inquiryId/messages', auth('inquiries:update'), validate(v.addMessage), c.addMessage);
router.get('/:inquiryId/attachments/:attachmentId', auth('inquiries:read'), validate(v.getAttachment), c.getAttachment);
router.get('/:inquiryId/activity', auth('inquiries:read'), validate(v.getInquiryActivity), c.getInquiryActivity);

module.exports = router;

const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { newsletterValidation: v } = require('../../validations');
const { newsletterController: c } = require('../../controllers');

const router = express.Router();

router.get('/stats', auth('newsletter:read'), validate(v.getStats), c.getStats);
router.post('/subscribers/bulk-delete', auth('newsletter:delete'), validate(v.deleteSubscribers), c.deleteSubscribers);
router.get('/subscribers/export', auth('newsletter:read'), validate(v.exportSubscribers), c.exportSubscribers);

router
  .route('/subscribers')
  .get(auth('newsletter:read'), validate(v.getSubscribers), c.getSubscribers)
  .post(auth('newsletter:create'), validate(v.addSubscriber), c.addSubscriber);

router
  .route('/subscribers/:subscriberId')
  .patch(auth('newsletter:update'), validate(v.updateSubscriber), c.updateSubscriber)
  .delete(auth('newsletter:delete'), validate(v.deleteSubscriber), c.deleteSubscriber);

router.patch('/subscribers/:subscriberId/status', auth('newsletter:update'), validate(v.setStatus), c.setStatus);

module.exports = router;

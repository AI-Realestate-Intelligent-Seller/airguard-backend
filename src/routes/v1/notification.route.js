const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { notificationValidation: v } = require('../../validations');
const { notificationController: c } = require('../../controllers');

const router = express.Router();

// any signed-in person, always their own notifications
router.get('/', auth(), validate(v.getNotifications), c.getNotifications);
router.get('/unread-count', auth(), c.getUnreadCount);
router.get('/stream', auth(), c.stream);
router.post('/read', auth(), validate(v.markRead), c.markRead);
router.post('/delete', auth(), validate(v.deleteNotifications), c.deleteNotifications);
router.route('/preferences').get(auth(), c.getPreferences).patch(auth(), validate(v.updatePreferences), c.updatePreferences);

module.exports = router;

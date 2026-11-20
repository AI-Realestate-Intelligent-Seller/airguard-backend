const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { bookingValidation: v } = require('../../validations');
const { bookingController: c } = require('../../controllers');

const router = express.Router();

router
  .route('/')
  .get(auth('demos:read'), validate(v.getBookings), c.getBookings)
  .post(auth('demos:create'), validate(v.createBooking), c.createBooking);

router.get('/stats', auth('demos:read'), c.getStats);
router.get('/agenda', auth('demos:read'), validate(v.getAgenda), c.getAgenda);

router
  .route('/:bookingId')
  .get(auth('demos:read'), validate(v.getBooking), c.getBooking)
  .patch(auth('demos:update'), validate(v.updateBooking), c.updateBooking)
  .delete(auth('demos:delete'), validate(v.deleteBooking), c.deleteBooking);

// assigning to someone else additionally needs demos:assign (checked in the service)
router.post('/:bookingId/schedule', auth('demos:update'), validate(v.scheduleBooking), c.scheduleBooking);
router.put('/:bookingId/members', auth('demos:update'), validate(v.updateMembers), c.updateMembers);
router.patch('/:bookingId/owner', auth('demos:update'), validate(v.assignBooking), c.assignBooking);
router.post('/:bookingId/transition', auth('demos:update'), validate(v.transitionBooking), c.transitionBooking);
router.get('/:bookingId/activity', auth('demos:read'), validate(v.getBookingActivity), c.getBookingActivity);

module.exports = router;

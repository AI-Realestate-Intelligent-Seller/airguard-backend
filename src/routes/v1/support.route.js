const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { supportValidation: v } = require('../../validations');
const { supportController: c } = require('../../controllers');

const router = express.Router();

router
  .route('/')
  .get(auth('support:read'), validate(v.getTickets), c.getTickets)
  .post(auth('support:create'), validate(v.createTicket), c.createTicket);

router.get('/stats', auth('support:read'), c.getStats);

router
  .route('/:ticketId')
  .get(auth('support:read'), validate(v.getTicket), c.getTicket)
  .patch(auth('support:update'), validate(v.updateTicket), c.updateTicket)
  .delete(auth('support:delete'), validate(v.deleteTicket), c.deleteTicket);

// assigning to someone else additionally needs support:assign (checked in the service)
router.patch('/:ticketId/assignee', auth('support:update'), validate(v.assignTicket), c.assignTicket);
router.patch('/:ticketId/status', auth('support:update'), validate(v.setStatus), c.setStatus);
router.post('/:ticketId/messages', auth('support:update'), validate(v.addMessage), c.addMessage);
router.get('/:ticketId/activity', auth('support:read'), validate(v.getTicketActivity), c.getTicketActivity);

module.exports = router;

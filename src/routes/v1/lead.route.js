const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { leadValidation: v } = require('../../validations');
const { leadController: c } = require('../../controllers');

const router = express.Router();

router
  .route('/')
  .get(auth('leads:read'), validate(v.getLeads), c.getLeads)
  .post(auth('leads:create'), validate(v.createLead), c.createLead);
router.get('/stats', auth('leads:read'), c.getStats);
// rows already parsed from a CSV in the CRM
router.post('/bulk-delete', auth('leads:delete'), validate(v.deleteLeads), c.deleteLeads);
router.post('/import', auth('leads:create'), validate(v.importLeads), c.importLeads);

router
  .route('/:leadId')
  .get(auth('leads:read'), validate(v.getLead), c.getLead)
  .patch(auth('leads:update'), validate(v.updateLead), c.updateLead)
  .delete(auth('leads:delete'), validate(v.deleteLead), c.deleteLead);

// "Send to sales": opens a deal at Qualified
router.post('/:leadId/convert', auth('leads:update'), validate(v.convertLead), c.convertLead);
router.get('/:leadId/activity', auth('leads:read'), validate(v.getLeadActivity), c.getLeadActivity);

module.exports = router;

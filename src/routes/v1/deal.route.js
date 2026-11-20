const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { dealValidation: v } = require('../../validations');
const { dealController: c } = require('../../controllers');
const { singleDocument } = require('../../middlewares/upload');

const router = express.Router();

// people without sales:assign only ever see (and change) the deals they own
router
  .route('/')
  .get(auth('sales:read'), validate(v.getDeals), c.getDeals)
  .post(auth('sales:create'), validate(v.createDeal), c.createDeal);
router.get('/stats', auth('sales:read'), c.getStats);

router
  .route('/:dealId')
  .get(auth('sales:read'), validate(v.getDeal), c.getDeal)
  .patch(auth('sales:update'), validate(v.updateDeal), c.updateDeal)
  .delete(auth('sales:delete'), validate(v.deleteDeal), c.deleteDeal);

// proposals: write, attach files, send now or schedule (people who can see the deal)
router
  .route('/:dealId/proposals')
  .get(auth('sales:read'), validate(v.listProposals), c.listProposals)
  .post(auth('sales:update'), validate(v.createProposal), c.createProposal);
router.post('/:dealId/proposals/files', auth('sales:update'), validate(v.uploadProposalFile), singleDocument, c.uploadProposalFile);
router.get('/:dealId/proposals/files/:fileId', auth('sales:read'), validate(v.getProposalFile), c.getProposalFile);
router
  .route('/:dealId/proposals/:proposalId')
  .patch(auth('sales:update'), validate(v.updateProposal), c.updateProposal)
  .delete(auth('sales:update'), validate(v.proposalAction), c.deleteProposal);
router.post('/:dealId/proposals/:proposalId/send', auth('sales:update'), validate(v.proposalAction), c.sendProposal);
router.post('/:dealId/proposals/:proposalId/cancel', auth('sales:update'), validate(v.proposalAction), c.cancelProposal);

router.post('/:dealId/stage', auth('sales:update'), validate(v.setStage), c.setStage);
router.get('/:dealId/activity', auth('sales:read'), validate(v.getDealActivity), c.getDealActivity);

module.exports = router;

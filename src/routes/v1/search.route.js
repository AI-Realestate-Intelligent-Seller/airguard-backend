const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const catchAsync = require('../../utils/catchAsync');
const { searchService } = require('../../services');
const { miscValidation } = require('../../validations');

const router = express.Router();

/** GET /search?q=liquid — records across modules the user can read (⌘K palette). */
router.get(
  '/',
  auth(),
  validate(miscValidation.search),
  catchAsync(async (req, res) => {
    const { q, limit } = req.validated.query;
    res.send({ results: await searchService.search(q, req.user, limit) });
  })
);

module.exports = router;

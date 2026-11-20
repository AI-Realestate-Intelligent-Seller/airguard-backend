const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { adminValidation: v } = require('../../validations');
const { adminController: c } = require('../../controllers');

const router = express.Router();

// '*' is held only by the Super Admin role (custom roles can't store it), so this is super-admin only
router.get('/overview', auth('*'), validate(v.getOverview), c.getOverview);

module.exports = router;

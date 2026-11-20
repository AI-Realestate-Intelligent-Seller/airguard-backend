const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { miscValidation } = require('../../validations');
const { metaController } = require('../../controllers');

const router = express.Router();

router.get('/', auth(), metaController.getMeta);
// owner / assignee pickers: active staff whose role grants ?permission=
router.get('/staff', auth(), validate(miscValidation.getStaff), metaController.getStaff);

module.exports = router;

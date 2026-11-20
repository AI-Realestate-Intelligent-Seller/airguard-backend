const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { activityValidation } = require('../../validations');
const { activityController } = require('../../controllers');

const router = express.Router();

router.get('/', auth('activity:read'), validate(activityValidation.getActivity), activityController.getActivity);

module.exports = router;

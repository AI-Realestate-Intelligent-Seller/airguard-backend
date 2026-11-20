const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { contactValidation: v } = require('../../validations');
const { contactController: c } = require('../../controllers');

const router = express.Router();

// Customer records. The full Customers screens arrive in Phase 4; demos and support use these now.
router
  .route('/')
  .get(auth('customers:read'), validate(v.getContacts), c.getContacts)
  .post(auth('customers:create'), validate(v.createContact), c.createContact);

router
  .route('/:contactId')
  .get(auth('customers:read'), validate(v.getContact), c.getContact)
  .patch(auth('customers:update'), validate(v.updateContact), c.updateContact);

module.exports = router;

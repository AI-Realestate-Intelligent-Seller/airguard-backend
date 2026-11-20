const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { roleValidation: v } = require('../../validations');
const { roleController: c } = require('../../controllers');

const router = express.Router();

// Any signed-in user may list roles (needed to render role badges/pickers);
// users:create/update holders need it to assign roles.
router.route('/').get(auth(), c.getRoles).post(auth('roles:manage'), validate(v.createRole), c.createRole);

router.get('/permissions', auth(), c.getPermissionCatalog);

router
  .route('/:roleId')
  .get(auth(), validate(v.getRole), c.getRole)
  .patch(auth('roles:manage'), validate(v.updateRole), c.updateRole)
  .delete(auth('roles:manage'), validate(v.deleteRole), c.deleteRole);

module.exports = router;

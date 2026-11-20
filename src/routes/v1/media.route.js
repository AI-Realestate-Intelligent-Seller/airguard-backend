const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { singleImage } = require('../../middlewares/upload');
const { miscValidation } = require('../../validations');
const { mediaController: c } = require('../../controllers');

const router = express.Router();

// Any signed-in user may upload an image; it only becomes visible once a record they can edit uses it.
router.post('/', auth(), singleImage, c.uploadImage);
// Public so the website and <img> tags can load it without a token.
router.get('/:mediaId', validate(miscValidation.getMedia), c.getFile);

module.exports = router;

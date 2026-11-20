const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { bookValidation: v } = require('../../validations');
const { bookController: c } = require('../../controllers');

const router = express.Router();

router
  .route('/')
  .get(auth('books:read'), validate(v.getBooks), c.getBooks)
  .post(auth('books:create'), validate(v.createBook), c.createBook);

router.put('/order', auth('books:update'), validate(v.reorderBooks), c.reorderBooks);

router
  .route('/:bookId')
  .get(auth('books:read'), validate(v.getBook), c.getBook)
  .patch(auth('books:update'), validate(v.updateBook), c.updateBook)
  .delete(auth('books:delete'), validate(v.deleteBook), c.deleteBook);

router.patch('/:bookId/status', auth('books:publish'), validate(v.setStatus), c.setStatus);
router.get('/:bookId/activity', auth('books:read'), validate(v.getBookActivity), c.getBookActivity);

module.exports = router;

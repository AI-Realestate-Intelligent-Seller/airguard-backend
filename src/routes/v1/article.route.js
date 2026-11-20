const express = require('express');
const auth = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const { articleValidation: v } = require('../../validations');
const { articleController: c } = require('../../controllers');

const router = express.Router();

router
  .route('/')
  .get(auth('articles:read'), validate(v.getArticles), c.getArticles)
  .post(auth('articles:create'), validate(v.createArticle), c.createArticle);

router.get('/tags', auth('articles:read'), c.getTags);

router
  .route('/:articleId')
  .get(auth('articles:read'), validate(v.getArticle), c.getArticle)
  .patch(auth('articles:update'), validate(v.updateArticle), c.updateArticle)
  .delete(auth('articles:delete'), validate(v.deleteArticle), c.deleteArticle);

// publishing changes what the website shows
router.patch('/:articleId/status', auth('articles:publish'), validate(v.setStatus), c.setStatus);
router.get('/:articleId/activity', auth('articles:read'), validate(v.getArticleActivity), c.getArticleActivity);

module.exports = router;

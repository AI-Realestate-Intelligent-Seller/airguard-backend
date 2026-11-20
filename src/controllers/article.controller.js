const { status: httpStatus } = require('http-status');
const pick = require('../utils/pick');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { articleService, activityService } = require('../services');
const { entityTypes } = require('../config/activity');

const getArticles = catchAsync(async (req, res) => {
  const { query } = req.validated;
  const [page, stats] = await Promise.all([
    articleService.queryArticles(
      pick(query, ['search', 'status', 'category', 'tag']),
      pick(query, ['sortBy', 'limit', 'page'])
    ),
    articleService.getArticleStats(),
  ]);
  res.send({ ...page, stats });
});

const getTags = catchAsync(async (req, res) => {
  res.send(await articleService.listTags());
});

const getArticle = catchAsync(async (req, res) => {
  res.send(await articleService.getArticleById(req.params.articleId));
});

const createArticle = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await articleService.createArticle(req.body, requestContext(req)));
});

const updateArticle = catchAsync(async (req, res) => {
  res.send(await articleService.updateArticle(req.params.articleId, req.body, requestContext(req)));
});

const setStatus = catchAsync(async (req, res) => {
  res.send(
    await articleService.setArticleStatus(req.params.articleId, req.body.status, req.body.publishedAt, requestContext(req))
  );
});

const deleteArticle = catchAsync(async (req, res) => {
  await articleService.deleteArticle(req.params.articleId, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

const getArticleActivity = catchAsync(async (req, res) => {
  res.send(await activityService.queryEntityActivity(entityTypes.ARTICLE, req.params.articleId, { limit: 50 }));
});

module.exports = {
  getArticles,
  getTags,
  getArticle,
  createArticle,
  updateArticle,
  setStatus,
  deleteArticle,
  getArticleActivity,
};

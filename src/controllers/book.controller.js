const { status: httpStatus } = require('http-status');
const pick = require('../utils/pick');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { bookService, activityService } = require('../services');
const { entityTypes } = require('../config/activity');

const getBooks = catchAsync(async (req, res) => {
  const { query } = req.validated;
  const [page, stats] = await Promise.all([
    bookService.queryBooks(pick(query, ['search', 'status']), pick(query, ['sortBy', 'limit', 'page'])),
    bookService.getBookStats(),
  ]);
  res.send({ ...page, stats });
});

const getBook = catchAsync(async (req, res) => {
  res.send(await bookService.getBookById(req.params.bookId));
});

const createBook = catchAsync(async (req, res) => {
  res.status(httpStatus.CREATED).send(await bookService.createBook(req.body, requestContext(req)));
});

const updateBook = catchAsync(async (req, res) => {
  res.send(await bookService.updateBook(req.params.bookId, req.body, requestContext(req)));
});

const setStatus = catchAsync(async (req, res) => {
  res.send(await bookService.setBookStatus(req.params.bookId, req.body.status, requestContext(req)));
});

const reorderBooks = catchAsync(async (req, res) => {
  res.send(await bookService.reorderBooks(req.body.ids, requestContext(req)));
});

const deleteBook = catchAsync(async (req, res) => {
  await bookService.deleteBook(req.params.bookId, requestContext(req));
  res.status(httpStatus.NO_CONTENT).send();
});

const getBookActivity = catchAsync(async (req, res) => {
  res.send(await activityService.queryEntityActivity(entityTypes.BOOK, req.params.bookId, { limit: 50 }));
});

module.exports = { getBooks, getBook, createBook, updateBook, setStatus, reorderBooks, deleteBook, getBookActivity };

const { status: httpStatus } = require('http-status');
const pick = require('../utils/pick');
const catchAsync = require('../utils/catchAsync');
const requestContext = require('../utils/requestContext');
const { contactService } = require('../services');

const getContacts = catchAsync(async (req, res) => {
  const { query } = req.validated;
  res.send(await contactService.queryContacts(pick(query, ['search']), pick(query, ['sortBy', 'limit', 'page'])));
});

const getContact = catchAsync(async (req, res) => {
  res.send(await contactService.getContactDetails(req.params.contactId));
});

const createContact = catchAsync(async (req, res) => {
  const contact = await contactService.createContact(req.body, requestContext(req));
  res.status(httpStatus.CREATED).send(await contactService.getContactById(contact.id));
});

const updateContact = catchAsync(async (req, res) => {
  res.send(await contactService.updateContact(req.params.contactId, req.body, requestContext(req)));
});

module.exports = { getContacts, getContact, createContact, updateContact };

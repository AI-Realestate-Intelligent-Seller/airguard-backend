const Joi = require('joi');
const { uuid, email, optionalText } = require('./custom.validation');
const { contactRef } = require('./contact.validation');
const { values, brands, ticketStatuses, ticketPriorities, ticketCategories, ticketChannels } = require('../config/enums');

const ticketIdParams = Joi.object().keys({ ticketId: uuid().required() });

const details = {
  subject: Joi.string().trim().min(3).max(200),
  brand: Joi.string()
    .valid(...values(brands))
    .allow(null, ''),
  productName: optionalText(150),
  category: Joi.string().valid(...values(ticketCategories)),
  priority: Joi.string().valid(...values(ticketPriorities)),
};

const getTickets = {
  query: Joi.object().keys({
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid('open', ...values(ticketStatuses)),
    // one priority or a comma list: "urgent,high"
    priority: Joi.string().pattern(
      new RegExp(`^(${values(ticketPriorities).join('|')})(,(${values(ticketPriorities).join('|')}))*$`)
    ),
    category: Joi.string().valid(...values(ticketCategories)),
    brand: Joi.string().valid(...values(brands)),
    assigneeId: Joi.alternatives().try(uuid(), Joi.string().valid('unassigned', 'me')),
    contactId: uuid(),
    sortBy: Joi.string(),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

const createTicket = {
  body: Joi.object()
    .keys({
      ...contactRef,
      ...details,
      subject: details.subject.required(),
      message: Joi.string().trim().min(1).max(20000).required(),
      channel: Joi.string()
        .valid(...values(ticketChannels))
        .default('manual'),
      priority: details.priority.default('normal'),
      category: details.category.default('question'),
      assigneeId: uuid().allow(null),
      notifyCustomer: Joi.boolean().default(false),
    })
    .xor('contactId', 'contact'),
};

const updateTicket = { params: ticketIdParams, body: Joi.object().keys(details).min(1) };

const setStatus = {
  params: ticketIdParams,
  body: Joi.object().keys({
    status: Joi.string()
      .valid(...values(ticketStatuses))
      .required(),
  }),
};

const assignTicket = { params: ticketIdParams, body: Joi.object().keys({ assigneeId: uuid().allow(null).required() }) };

const addMessage = {
  params: ticketIdParams,
  body: Joi.object().keys({
    body: Joi.string().trim().min(1).max(20000).required(),
    kind: Joi.string().valid('reply', 'note', 'customer').default('reply'),
    status: Joi.string().valid(...values(ticketStatuses)),
  }),
};

const getTicket = { params: ticketIdParams };

/** Website support form. */
const submitTicket = {
  body: Joi.object().keys({
    firstName: Joi.string().trim().min(1).max(100).required(),
    lastName: optionalText(100),
    email: email().required(),
    phone: optionalText(30),
    organization: optionalText(200),
    subject: Joi.string().trim().min(3).max(200).required(),
    message: Joi.string().trim().min(5).max(5000).required(),
    brand: Joi.string()
      .valid(...values(brands))
      .allow(null, ''),
    productName: optionalText(150),
    category: Joi.string()
      .valid(...values(ticketCategories))
      .default('question'),
    orderNumber: optionalText(60),
    website: Joi.any().strip(),
  }),
};

module.exports = {
  getTickets,
  createTicket,
  updateTicket,
  setStatus,
  assignTicket,
  addMessage,
  getTicket,
  deleteTicket: getTicket,
  getTicketActivity: getTicket,
  submitTicket,
};

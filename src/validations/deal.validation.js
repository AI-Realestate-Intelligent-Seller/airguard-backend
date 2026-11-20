const Joi = require('joi');
const { uuid, email, optionalText } = require('./custom.validation');
const { contactRef, customersList } = require('./contact.validation');
const { values, brands, currencies, dealStages, dealSources, dealLostReasons, OPEN_DEAL_STAGES } = require('../config/enums');

const dealIdParams = Joi.object().keys({ dealId: uuid().required() });
const amount = () => Joi.number().min(0).max(1e11).precision(2);

const item = Joi.object().keys({
  productId: uuid().allow(null),
  name: Joi.string().trim().min(1).max(200).required(),
  sku: optionalText(80),
  quantity: Joi.number().integer().min(1).max(100000).required(),
  unitPrice: amount().required(),
});
const items = Joi.array().items(item).max(100);
const brand = () =>
  Joi.string()
    .valid(...values(brands))
    .allow(null);

const details = {
  title: Joi.string().trim().min(1).max(200),
  brand: brand(),
  value: amount(),
  currency: Joi.string()
    .uppercase()
    .valid(...currencies),
  expectedCloseDate: Joi.date().iso().allow(null),
  source: Joi.string().valid(...values(dealSources)),
  nextStep: optionalText(200),
  nextStepAt: Joi.date().iso().allow(null),
  notes: optionalText(10000),
  items,
};

const getDeals = {
  query: Joi.object().keys({
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid('open', 'closed', 'won', 'lost'),
    stage: Joi.string().valid(...values(dealStages)),
    brand: Joi.string().valid('none', ...values(brands)),
    source: Joi.string().valid(...values(dealSources)),
    ownerId: Joi.alternatives().try(uuid(), Joi.string().valid('unassigned', 'me')),
    contactId: uuid(),
    inquiryId: uuid(),
    bookingId: uuid(),
    orderId: uuid(),
    leadId: uuid(),
    overdue: Joi.boolean(),
    sortBy: Joi.string().valid(
      'updatedAt:desc',
      'createdAt:desc',
      'value:desc',
      'value:asc',
      'expectedCloseDate:asc',
      'nextStepAt:asc',
      'closedAt:desc',
      'number:desc'
    ),
    limit: Joi.number().integer().min(1).max(500), // the board loads every open deal
    page: Joi.number().integer().min(1),
  }),
};

const getDeal = { params: dealIdParams };

const createDeal = {
  body: Joi.object()
    .keys({
      ...contactRef,
      customers: customersList,
      ...details,
      stage: Joi.string().valid(...OPEN_DEAL_STAGES),
      ownerId: uuid().allow(null),
      inquiryId: uuid().allow(null),
      bookingId: uuid().allow(null),
    })
    .oxor('contactId', 'contact', 'customers'), // or none when it comes from an inquiry / demo
};

const updateDeal = {
  params: dealIdParams,
  body: Joi.object()
    .keys({
      ...details,
      customers: customersList, // replaces the list; the first is the main contact
      ownerId: uuid().allow(null),
      bookingId: uuid().allow(null),
    })
    .min(1),
};

const setStage = {
  params: dealIdParams,
  body: Joi.object().keys({
    stage: Joi.string()
      .valid(...values(dealStages))
      .required(),
    lostReason: Joi.when('stage', {
      is: 'lost',
      then: Joi.string()
        .valid(...values(dealLostReasons))
        .required(),
      otherwise: Joi.forbidden(),
    }),
    lostNote: optionalText(500),
  }),
};

const deleteDeal = { params: dealIdParams };
const getDealActivity = { params: dealIdParams };

/* ---- proposals ---- */
const proposalParams = Joi.object().keys({ dealId: uuid().required(), proposalId: uuid().required() });
const proposalFields = {
  subject: Joi.string().trim().min(1).max(200),
  message: Joi.string().trim().min(1).max(20000),
  recipientIds: Joi.array().items(uuid()).min(1).max(20).unique(), // customers on the deal; default: all with an email
  cc: Joi.array().items(email()).max(10).unique(),
  includeProducts: Joi.boolean(),
  fileIds: Joi.array().items(uuid()).max(5).unique(),
  sendAt: Joi.date().iso().allow(null), // none / null = send now
  draft: Joi.boolean(), // save without sending
};
const listProposals = { params: dealIdParams };
const uploadProposalFile = { params: dealIdParams };
const getProposalFile = { params: Joi.object().keys({ dealId: uuid().required(), fileId: uuid().required() }) };
const createProposal = {
  params: dealIdParams,
  body: Joi.object().keys({
    ...proposalFields,
    subject: proposalFields.subject.required(),
    message: proposalFields.message.required(),
  }),
};
const updateProposal = { params: proposalParams, body: Joi.object().keys(proposalFields).min(1) };
const proposalAction = { params: proposalParams };

module.exports = {
  getDeals,
  getDeal,
  createDeal,
  updateDeal,
  setStage,
  deleteDeal,
  getDealActivity,
  listProposals,
  uploadProposalFile,
  getProposalFile,
  createProposal,
  updateProposal,
  proposalAction,
};

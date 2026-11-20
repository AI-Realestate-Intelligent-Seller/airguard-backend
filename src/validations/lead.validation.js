const Joi = require('joi');
const { uuid, optionalText } = require('./custom.validation');
const { contactRef, customersList } = require('./contact.validation');
const { values, brands, leadStatuses, leadSources } = require('../config/enums');

const leadIdParams = Joi.object().keys({ leadId: uuid().required() });
const details = {
  brand: Joi.string()
    .valid(...values(brands))
    .allow(null),
  interest: optionalText(200),
  source: Joi.string().valid(...values(leadSources)),
  ownerId: uuid().allow(null),
  notes: optionalText(10000),
};
const editableStatuses = values(leadStatuses).filter((s) => s !== 'converted');

const getLeads = {
  query: Joi.object().keys({
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid('open', ...values(leadStatuses)),
    brand: Joi.string().valid(...values(brands)),
    source: Joi.string().valid(...values(leadSources)),
    ownerId: Joi.alternatives().try(uuid(), Joi.string().valid('unassigned', 'me')),
    sortBy: Joi.string().valid('createdAt:desc', 'createdAt:asc', 'updatedAt:desc', 'number:desc'),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

const createLead = {
  body: Joi.object()
    .keys({
      ...contactRef,
      customers: customersList,
      ...details,
      status: Joi.string().valid('new', 'contacted', 'qualified'),
    })
    .xor('contactId', 'contact', 'customers'),
};

const updateLead = {
  params: leadIdParams,
  body: Joi.object()
    .keys({
      ...details,
      customers: customersList, // replaces the list; the first is the main contact
      status: Joi.string().valid(...editableStatuses),
      disqualifiedReason: optionalText(300),
    })
    .min(1),
};

const convertLead = {
  params: leadIdParams,
  body: Joi.object().keys({
    ownerId: uuid().allow(null), // null / missing = next sales rep in turn
    title: optionalText(200),
    value: Joi.number().min(0).max(1e11).precision(2),
    notes: optionalText(10000),
  }),
};

const getLead = { params: leadIdParams };
const deleteLead = { params: leadIdParams };
const getLeadActivity = { params: leadIdParams };

const importRow = Joi.object()
  .keys({
    firstName: optionalText(100),
    lastName: optionalText(100),
    email: Joi.string().trim().max(254).allow('', null),
    phone: optionalText(30),
    organizationName: optionalText(200),
    jobTitle: optionalText(100),
    brand: optionalText(60),
    interest: optionalText(300),
    notes: optionalText(5000),
  })
  .unknown(false);
const importLeads = {
  body: Joi.object().keys({
    rows: Joi.array().items(importRow).min(1).max(1000).required(),
    source: Joi.string()
      .valid(...values(leadSources))
      .default('import'),
    brand: Joi.string()
      .valid(...values(brands))
      .allow(null),
    ownerId: uuid().allow(null),
    offset: Joi.number().integer().min(0).max(100000).default(0), // rows already sent (batches)
  }),
};

const deleteLeads = { body: Joi.object().keys({ ids: Joi.array().items(uuid()).min(1).max(200).unique().required() }) };

module.exports = { deleteLeads, importLeads, getLeads, getLead, createLead, updateLead, convertLead, deleteLead, getLeadActivity };

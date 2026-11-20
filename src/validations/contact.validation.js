const Joi = require('joi');
const { uuid, email, optionalText } = require('./custom.validation');
const { values, contactSources } = require('../config/enums');

/** Inline "new contact" used by booking/ticket forms and the public forms. */
const contactInput = Joi.object().keys({
  firstName: Joi.string().trim().min(1).max(100).required(),
  lastName: optionalText(100),
  email: email().allow('', null),
  phone: optionalText(30),
  jobTitle: optionalText(100),
  organizationName: optionalText(200),
});

/** Either an existing contactId or a new `contact` object. */
const contactRef = {
  contactId: uuid(),
  contact: contactInput,
};

/** Several customers (deals, leads): each an existing contactId or a new contact; the first is the main contact. */
const customersList = Joi.array()
  .items(Joi.object().keys(contactRef).xor('contactId', 'contact'))
  .min(1)
  .max(20);

const contactIdParams = Joi.object().keys({ contactId: uuid().required() });

const getContacts = {
  query: Joi.object().keys({
    search: Joi.string().trim().allow(''),
    sortBy: Joi.string(),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

const createContact = {
  body: contactInput.keys({
    source: Joi.string()
      .valid(...values(contactSources))
      .default('manual'),
    notes: optionalText(5000),
  }),
};

const updateContact = {
  params: contactIdParams,
  body: Joi.object()
    .keys({
      firstName: Joi.string().trim().min(1).max(100),
      lastName: optionalText(100),
      email: email().allow('', null),
      phone: optionalText(30),
      jobTitle: optionalText(100),
      organizationName: optionalText(200),
      source: Joi.string().valid(...values(contactSources)),
      notes: optionalText(5000),
    })
    .min(1),
};

const getContact = { params: contactIdParams };

module.exports = {
  customersList,
  contactInput,
  contactRef,
  getContacts,
  createContact,
  updateContact,
  getContact,
};

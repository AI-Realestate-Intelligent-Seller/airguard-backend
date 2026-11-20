const Joi = require('joi');
const { uuid, email, optionalText } = require('./custom.validation');
const { contactRef } = require('./contact.validation');
const {
  values,
  brands,
  ticketPriorities,
  inquiryStatuses,
  inquiryChannels,
  inboxIcons,
  inboxColors,
} = require('../config/enums');

const inquiryIdParams = Joi.object().keys({ inquiryId: uuid().required() });
const inboxKey = Joi.string()
  .trim()
  .lowercase()
  .max(40)
  .pattern(/^[a-z0-9-]+$/);
const priorities = values(ticketPriorities);

const details = {
  subject: Joi.string().trim().min(3).max(200),
  priority: Joi.string().valid(...priorities),
  brand: Joi.string()
    .valid(...values(brands))
    .allow(null, ''),
  productName: optionalText(150),
  orderNumber: optionalText(60),
  followUpAt: Joi.date().iso().allow(null),
};

const getInquiries = {
  query: Joi.object().keys({
    inbox: inboxKey,
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid('open', ...values(inquiryStatuses)),
    priority: Joi.string().pattern(new RegExp(`^(${priorities.join('|')})(,(${priorities.join('|')}))*$`)),
    channel: Joi.string().valid(...values(inquiryChannels)),
    brand: Joi.string().valid(...values(brands)),
    assigneeId: Joi.alternatives().try(uuid(), Joi.string().valid('unassigned', 'me')),
    contactId: uuid(),
    followUp: Joi.string().valid('due', 'scheduled'),
    sortBy: Joi.string(),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

const getStats = { query: Joi.object().keys({ inbox: inboxKey }) };

const createInquiry = {
  body: Joi.object()
    .keys({
      inbox: inboxKey.required(),
      ...contactRef,
      ...details,
      subject: details.subject.required(),
      message: Joi.string().trim().min(1).max(20000).required(),
      channel: Joi.string()
        .valid(...values(inquiryChannels))
        .default('phone'),
      priority: details.priority.default('normal'),
      // 'auto' = next member of the inbox team, null = leave unassigned
      assigneeId: Joi.alternatives().try(uuid(), Joi.string().valid('auto')).allow(null).default('auto'),
      notifyCustomer: Joi.boolean().default(false),
    })
    .xor('contactId', 'contact'),
};

const updateInquiry = {
  params: inquiryIdParams,
  body: Joi.object()
    .keys({ ...details, inbox: inboxKey })
    .min(1),
};
const setStatus = {
  params: inquiryIdParams,
  body: Joi.object().keys({
    status: Joi.string()
      .valid(...values(inquiryStatuses))
      .required(),
  }),
};
const assignInquiry = { params: inquiryIdParams, body: Joi.object().keys({ assigneeId: uuid().allow(null).required() }) };
const addMessage = {
  params: inquiryIdParams,
  body: Joi.object().keys({
    body: Joi.string().trim().min(1).max(20000).required(),
    kind: Joi.string().valid('reply', 'note', 'customer').default('reply'),
    status: Joi.string().valid(...values(inquiryStatuses)),
    followUpAt: Joi.date().iso().allow(null),
    // replies only: extra recipients (the customer is always "To")
    cc: Joi.array().items(email()).max(20).unique(),
    bcc: Joi.array().items(email()).max(20).unique(),
  }),
};
const getInquiry = { params: inquiryIdParams };
const getAttachment = { params: Joi.object().keys({ inquiryId: uuid().required(), attachmentId: uuid().required() }) };

/* ---- inboxes ---- */
const inboxIdParams = Joi.object().keys({ inboxId: Joi.alternatives().try(uuid(), inboxKey).required() });
const inboxFields = {
  name: Joi.string().trim().min(2).max(80),
  description: optionalText(300),
  icon: Joi.string().valid(...inboxIcons),
  color: Joi.string().valid(...inboxColors),
  isPublic: Joi.boolean(),
  autoAssign: Joi.boolean(),
  createsDeals: Joi.boolean(),
  isActive: Joi.boolean(),
  memberIds: Joi.array().items(uuid()).max(100).unique(),
};
const getInboxes = { query: Joi.object().keys({ includeInactive: Joi.boolean() }) };
const createInbox = { body: Joi.object().keys({ ...inboxFields, name: inboxFields.name.required() }) };
const updateInbox = { params: inboxIdParams, body: Joi.object().keys(inboxFields).min(1) };

/* ---- public ---- */
const submitInquiry = {
  body: Joi.object().keys({
    inbox: inboxKey.default('general'),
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
    orderNumber: optionalText(60),
    website: Joi.any().strip(),
  }),
};
/** token in the query, or "Authorization: Bearer …" (Vercel Cron) */
const pollMailbox = { query: Joi.object().keys({ token: Joi.string().max(200) }) };

module.exports = {
  getInquiries,
  getStats,
  createInquiry,
  updateInquiry,
  setStatus,
  assignInquiry,
  addMessage,
  getInquiry,
  getAttachment,
  deleteInquiry: getInquiry,
  getInquiryActivity: getInquiry,
  getInboxes,
  createInbox,
  updateInbox,
  submitInquiry,
  pollMailbox,
};

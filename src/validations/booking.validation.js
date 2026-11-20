const Joi = require('joi');
const { uuid, email, optionalText } = require('./custom.validation');
const { contactRef, contactInput } = require('./contact.validation');
const { values, brands, bookingTypes, bookingStatuses, bookingSources } = require('../config/enums');

const bookingIdParams = Joi.object().keys({ bookingId: uuid().required() });
const duration = Joi.number().integer().min(10).max(480);

const details = {
  brand: Joi.string().valid(...values(brands)),
  productName: optionalText(150),
  type: Joi.string().valid(...values(bookingTypes)),
  durationMinutes: duration,
  location: optionalText(500),
  notes: optionalText(5000),
  customerMessage: optionalText(5000),
  preferredDate: Joi.date().iso().allow(null, ''),
  preferredTime: optionalText(40),
};

const getBookings = {
  query: Joi.object().keys({
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid('open', ...values(bookingStatuses)),
    ownerId: Joi.alternatives().try(uuid(), Joi.string().valid('unassigned', 'me')),
    brand: Joi.string().valid(...values(brands)),
    type: Joi.string().valid(...values(bookingTypes)),
    contactId: uuid(),
    from: Joi.date().iso(),
    to: Joi.date().iso(),
    sortBy: Joi.string(),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

const getAgenda = {
  query: Joi.object().keys({
    from: Joi.date().iso().required(),
    to: Joi.date().iso().greater(Joi.ref('from')).required(),
    ownerId: Joi.alternatives().try(uuid(), Joi.string().valid('unassigned', 'me')),
  }),
};

/** One person in the meeting: an existing customer, a new customer, a team member, or a team member invited by email. */
const member = Joi.alternatives().try(
  Joi.object().keys({ contactId: uuid().required() }),
  Joi.object().keys({ contact: contactInput.required() }),
  Joi.object().keys({ userId: uuid().required() }),
  Joi.object().keys({
    guest: Joi.object()
      .keys({ email: email().max(254).required(), name: Joi.string().trim().max(120).allow('', null) })
      .required(),
  })
);
const members = Joi.array().items(member).min(1).max(25);

const createBooking = {
  body: Joi.object()
    .keys({
      ...contactRef,
      ...details,
      brand: details.brand.required(),
      source: Joi.string()
        .valid(...values(bookingSources))
        .default('manual'),
      scheduledAt: Joi.date().iso().allow(null),
      ownerId: uuid().allow(null),
      members, // customers + staff; replaces contactId/contact (still accepted for one customer)
      notifyCustomer: Joi.boolean().default(false), // email every member when scheduled at creation
    })
    .xor('contactId', 'contact', 'members'),
};

const updateMembers = {
  params: bookingIdParams,
  body: Joi.object().keys({
    members: members.required(),
    notify: Joi.boolean().default(true), // invite people who were just added (scheduled demos)
  }),
};

const updateBooking = { params: bookingIdParams, body: Joi.object().keys(details).min(1) };

const scheduleBooking = {
  params: bookingIdParams,
  body: Joi.object().keys({
    scheduledAt: Joi.date().iso().required(),
    durationMinutes: duration,
    location: optionalText(500),
    type: details.type,
    ownerId: uuid().allow(null),
    notifyCustomer: Joi.boolean().default(true),
  }),
};

const assignBooking = { params: bookingIdParams, body: Joi.object().keys({ ownerId: uuid().allow(null).required() }) };

const transitionBooking = {
  params: bookingIdParams,
  body: Joi.object().keys({
    action: Joi.string().valid('complete', 'no_show', 'cancel', 'reopen').required(),
    outcome: optionalText(5000),
    notes: optionalText(5000),
    reason: optionalText(500),
    notifyCustomer: Joi.boolean().default(true), // cancel only
  }),
};

const getBooking = { params: bookingIdParams };

/** Website "Book a demo" form. */
const requestDemo = {
  body: Joi.object().keys({
    firstName: Joi.string().trim().min(1).max(100).required(),
    lastName: optionalText(100),
    email: email().required(),
    phone: optionalText(30),
    organization: optionalText(200),
    jobTitle: optionalText(100),
    brand: Joi.string()
      .valid(...values(brands))
      .required(),
    productName: optionalText(150),
    type: Joi.string()
      .valid(...values(bookingTypes))
      .default('virtual'),
    preferredDate: Joi.date().iso().min('now').allow(null, ''),
    preferredTime: optionalText(40),
    message: optionalText(2000),
    website: Joi.any().strip(), // honeypot — see middlewares/publicForm.js
  }),
};

module.exports = {
  getBookings,
  getAgenda,
  createBooking,
  updateBooking,
  scheduleBooking,
  assignBooking,
  transitionBooking,
  updateMembers,
  getBooking,
  deleteBooking: getBooking,
  getBookingActivity: getBooking,
  requestDemo,
};

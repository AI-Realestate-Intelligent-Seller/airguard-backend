const Joi = require('joi');
const { uuid, email, optionalText } = require('./custom.validation');
const { contactRef, contactInput } = require('./contact.validation');
const {
  values,
  brands,
  currencies,
  orderStatuses,
  orderSources,
  paymentStatuses,
  paymentMethods,
  shipmentCarriers,
  shipmentStatuses,
} = require('../config/enums');

const orderIdParams = Joi.object().keys({ orderId: uuid().required() });
const shipmentParams = Joi.object().keys({ orderId: uuid().required(), shipmentId: uuid().required() });
const amount = () => Joi.number().min(0).max(1e11).precision(2);

const item = Joi.object().keys({
  id: uuid(), // keep an existing line (shipments refer to it)
  productId: uuid().allow(null),
  brand: Joi.string()
    .valid(...values(brands))
    .allow(null, ''),
  name: Joi.string().trim().min(1).max(200).required(),
  sku: optionalText(80),
  quantity: Joi.number().integer().min(1).max(100000).required(),
  unitPrice: amount().required(),
  discount: amount(),
});
const items = Joi.array().items(item).min(1).max(100);

const address = Joi.object()
  .keys({
    name: optionalText(120),
    phone: optionalText(40),
    line1: optionalText(200),
    line2: optionalText(200),
    city: optionalText(100),
    region: optionalText(100),
    postalCode: optionalText(20),
    country: optionalText(80),
  })
  .allow(null);

const money = {
  discountTotal: amount(),
  shippingFee: amount(),
  taxTotal: amount(),
};

const getOrders = {
  query: Joi.object().keys({
    search: Joi.string().trim().allow(''),
    status: Joi.string().valid('open', 'to_ship', 'in_transit', ...values(orderStatuses)),
    paymentStatus: Joi.string().valid('due', ...values(paymentStatuses)),
    brand: Joi.string().valid(...values(brands)),
    source: Joi.string().valid(...values(orderSources)),
    ownerId: Joi.alternatives().try(uuid(), Joi.string().valid('unassigned', 'me')),
    contactId: uuid(),
    inquiryId: uuid(),
    bookingId: uuid(),
    from: Joi.date().iso(),
    to: Joi.date().iso(),
    sortBy: Joi.string().valid(
      'placedAt:desc',
      'placedAt:asc',
      'total:desc',
      'total:asc',
      'number:desc',
      'number:asc',
      'updatedAt:desc'
    ),
    limit: Joi.number().integer().min(1).max(100),
    page: Joi.number().integer().min(1),
  }),
};

const getOrder = { params: orderIdParams };

const createOrder = {
  body: Joi.object()
    .keys({
      ...contactRef,
      items: items.required(),
      ...money,
      status: Joi.string().valid('pending', 'confirmed').default('pending'),
      source: Joi.string()
        .valid(...values(orderSources))
        .default('manual'),
      currency: Joi.string()
        .uppercase()
        .valid(...currencies),
      amountPaid: amount(),
      paymentMethod: Joi.string()
        .valid(...values(paymentMethods))
        .allow(null, ''),
      shippingAddress: address,
      customerNote: optionalText(2000),
      notes: optionalText(5000),
      ownerId: uuid().allow(null),
      inquiryId: uuid().allow(null),
      bookingId: uuid().allow(null),
      dealId: uuid().allow(null), // "Create order" on a deal: links it and marks the deal won
      placedAt: Joi.date().iso(),
      notifyCustomer: Joi.boolean().default(false), // email the confirmation (status confirmed)
    })
    .oxor('contactId', 'contact'), // or neither when it comes from an inquiry / demo
};

const updateOrder = {
  params: orderIdParams,
  body: Joi.object()
    .keys({
      contactId: uuid(),
      items,
      ...money,
      currency: Joi.string()
        .uppercase()
        .valid(...currencies),
      source: Joi.string().valid(...values(orderSources)),
      shippingAddress: address,
      customerNote: optionalText(2000),
      notes: optionalText(5000),
      ownerId: uuid().allow(null),
      placedAt: Joi.date().iso(),
    })
    .min(1),
};

const setStatus = {
  params: orderIdParams,
  body: Joi.object().keys({
    status: Joi.string()
      .valid(...values(orderStatuses))
      .required(),
    reason: optionalText(500),
    notifyCustomer: Joi.boolean().default(false),
  }),
};

const updatePayment = {
  params: orderIdParams,
  body: Joi.object()
    .keys({
      amountPaid: amount(),
      paymentMethod: Joi.string()
        .valid(...values(paymentMethods))
        .allow(null, ''),
      refunded: Joi.boolean().default(false),
    })
    .or('amountPaid', 'paymentMethod', 'refunded'),
};

const shipmentItems = Joi.array()
  .items(
    Joi.object().keys({ orderItemId: uuid().required(), quantity: Joi.number().integer().min(0).max(100000).required() })
  )
  .min(1)
  .unique('orderItemId');

const shipmentFields = {
  carrier: Joi.string().valid(...values(shipmentCarriers)),
  carrierName: optionalText(80),
  trackingNumber: optionalText(120),
  trackingUrl: Joi.string()
    .trim()
    .uri({ scheme: ['http', 'https'] })
    .max(500)
    .allow('', null),
  estimatedDelivery: Joi.date().iso().allow(null, ''),
  notes: optionalText(2000),
  status: Joi.string().valid(...values(shipmentStatuses)),
  shippedAt: Joi.date().iso(),
  deliveredAt: Joi.date().iso(),
  notifyCustomer: Joi.boolean().default(true), // email the tracking once the customer can follow the parcel
};

const addShipment = {
  params: orderIdParams,
  body: Joi.object().keys({ ...shipmentFields, carrier: shipmentFields.carrier.required(), items: shipmentItems }),
};

const updateShipment = { params: shipmentParams, body: Joi.object().keys(shipmentFields).min(1) };
const deleteShipment = { params: shipmentParams };
const deleteOrder = { params: orderIdParams };
const getOrderActivity = { params: orderIdParams };

/** Website purchase (POST /public/orders?token=). */
const importOrder = {
  query: Joi.object().keys({ token: Joi.string().max(200).required() }),
  body: Joi.object().keys({
    externalRef: Joi.string().trim().min(1).max(80).required(), // the website's order number
    source: Joi.string()
      .valid(...values(orderSources))
      .default('website'),
    customer: contactInput.keys({ email: email().required() }).required(),
    items: items.required(),
    ...money,
    currency: Joi.string()
      .uppercase()
      .valid(...currencies),
    status: Joi.string().valid('pending', 'confirmed').default('pending'),
    amountPaid: amount(),
    paymentStatus: Joi.string().valid(...values(paymentStatuses)),
    paymentMethod: Joi.string()
      .valid(...values(paymentMethods))
      .allow(null, ''),
    shippingAddress: address,
    customerNote: optionalText(2000),
    placedAt: Joi.date().iso(),
  }),
};

module.exports = {
  getOrders,
  getOrder,
  createOrder,
  updateOrder,
  setStatus,
  updatePayment,
  addShipment,
  updateShipment,
  deleteShipment,
  deleteOrder,
  getOrderActivity,
  importOrder,
};

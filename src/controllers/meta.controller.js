const { departments } = require('../config/departments');
const { roleColors } = require('../config/roles');
const { modules, actionLabels } = require('../config/permissions');
const enums = require('../config/enums');
const config = require('../config/config');
const catchAsync = require('../utils/catchAsync');
const { staffService } = require('../services');

/** Static lookups the CRM needs to render forms (no DB access). */
const getMeta = (req, res) => {
  const {
    values,
    OPEN_BOOKING_STATUSES,
    OPEN_TICKET_STATUSES,
    OPEN_INQUIRY_STATUSES,
    OPEN_ORDER_STATUSES,
    ORDER_TRANSITIONS,
    ACTIVE_SHIPMENT_STATUSES,
    OPEN_DEAL_STAGES,
    OPEN_LEAD_STATUSES,
    ...options
  } = enums;
  res.send({
    departments,
    roleColors,
    permissions: { modules, actionLabels },
    options: {
      ...options,
      openBookingStatuses: OPEN_BOOKING_STATUSES,
      openTicketStatuses: OPEN_TICKET_STATUSES,
      openInquiryStatuses: OPEN_INQUIRY_STATUSES,
      openOrderStatuses: OPEN_ORDER_STATUSES,
      orderTransitions: ORDER_TRANSITIONS,
      openDealStages: OPEN_DEAL_STAGES,
      openLeadStatuses: OPEN_LEAD_STATUSES,
      defaultOrderCurrency: config.orders.currency,
      notificationsLive: config.notifications.stream,
    },
  });
};

const getStaff = catchAsync(async (req, res) => {
  res.send(await staffService.listStaff(req.validated.query.permission));
});

module.exports = { getMeta, getStaff };

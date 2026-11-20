/**
 * Fixed option lists for the CRM modules. Each list is [{ value, label, ... }] so the
 * CRM can render pickers and badges straight from GET /meta.
 * `values(list)` gives the allowed values for Joi.
 */
const values = (list) => list.map((o) => o.value);

/** Brands sold by AirGuard Health (the product catalog in Phase 4 uses the same slugs). */
const brands = [
  { value: 'airguard', label: 'AirGuard' },
  { value: 'king-hydrogen', label: 'King Hydrogen' },
  { value: 'arcane-herb', label: 'Arcane Herb' },
];

const contactSources = [
  { value: 'website', label: 'Website' },
  { value: 'phone', label: 'Phone' },
  { value: 'email', label: 'Email' },
  { value: 'referral', label: 'Referral' },
  { value: 'event', label: 'Event' },
  { value: 'manual', label: 'Added by staff' },
];

/* ---------- demo bookings ---------- */
const bookingTypes = [
  { value: 'virtual', label: 'Video call' },
  { value: 'in_person', label: 'In person' },
  { value: 'phone', label: 'Phone call' },
];

/** Lifecycle: requested → scheduled → completed | no_show | cancelled */
const bookingStatuses = [
  { value: 'requested', label: 'Requested', tone: 'coral' },
  { value: 'scheduled', label: 'Scheduled', tone: 'info' },
  { value: 'completed', label: 'Completed', tone: 'success' },
  { value: 'no_show', label: 'No-show', tone: 'warning' },
  { value: 'cancelled', label: 'Cancelled', tone: 'neutral' },
];
const OPEN_BOOKING_STATUSES = ['requested', 'scheduled'];

const bookingSources = [
  { value: 'website', label: 'Website' },
  { value: 'phone', label: 'Phone' },
  { value: 'email', label: 'Email' },
  { value: 'manual', label: 'Added by staff' },
];

/* ---------- support ---------- */
const ticketStatuses = [
  { value: 'new', label: 'New', tone: 'coral' },
  { value: 'open', label: 'Open', tone: 'info' },
  { value: 'pending', label: 'Waiting on customer', tone: 'warning' },
  { value: 'resolved', label: 'Resolved', tone: 'success' },
  { value: 'closed', label: 'Closed', tone: 'neutral' },
];
const OPEN_TICKET_STATUSES = ['new', 'open', 'pending'];

const ticketPriorities = [
  { value: 'low', label: 'Low', rank: 0 },
  { value: 'normal', label: 'Normal', rank: 1 },
  { value: 'high', label: 'High', rank: 2 },
  { value: 'urgent', label: 'Urgent', rank: 3 },
];

const ticketCategories = [
  { value: 'question', label: 'Product question' },
  { value: 'technical', label: 'Technical issue' },
  { value: 'order', label: 'Order & delivery' },
  { value: 'warranty', label: 'Warranty & returns' },
  { value: 'billing', label: 'Billing' },
  { value: 'other', label: 'Other' },
];

const ticketChannels = [
  { value: 'web', label: 'Website form' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'manual', label: 'Added by staff' },
];

/* ---------- inquiry inbox ---------- */
const inquiryStatuses = [
  { value: 'new', label: 'New', tone: 'accent' },
  { value: 'open', label: 'Open', tone: 'info' },
  { value: 'pending', label: 'Waiting on customer', tone: 'warning' },
  { value: 'resolved', label: 'Resolved', tone: 'success' },
  { value: 'closed', label: 'Closed', tone: 'neutral' },
  { value: 'spam', label: 'Spam', tone: 'danger' },
];
const OPEN_INQUIRY_STATUSES = ['new', 'open', 'pending'];

const inquiryChannels = [
  { value: 'web', label: 'Website form' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone call' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'social', label: 'Social media' },
  { value: 'walk_in', label: 'In person' },
  { value: 'manual', label: 'Added by staff' },
];

/** Icons an inbox can use (lucide names, rendered by the CRM). */
const inboxIcons = [
  'inbox',
  'package-search',
  'truck',
  'handshake',
  'mail',
  'messages-square',
  'building-2',
  'stethoscope',
  'megaphone',
  'wrench',
  'globe',
  'briefcase',
];
const inboxColors = ['navy', 'sky', 'emerald', 'violet', 'amber', 'rose', 'aqua', 'slate'];

/* ---------- newsletter ---------- */
const subscriptionStatuses = [
  { value: 'subscribed', label: 'Subscribed', tone: 'success' },
  { value: 'unsubscribed', label: 'Unsubscribed', tone: 'neutral' },
];

const subscriptionSources = [
  { value: 'website', label: 'Website sign-up' },
  { value: 'checkout', label: 'Checkout' },
  { value: 'event', label: 'Event' },
  { value: 'import', label: 'Import' },
  { value: 'manual', label: 'Added by staff' },
];

/* ---------- bookstore ---------- */
const bookStatuses = [
  { value: 'draft', label: 'Draft', tone: 'neutral' },
  { value: 'published', label: 'Published', tone: 'success' },
  { value: 'archived', label: 'Archived', tone: 'warning' },
];

/* ---------- articles ---------- */
const articleStatuses = [
  { value: 'draft', label: 'Draft', tone: 'neutral' },
  { value: 'published', label: 'Published', tone: 'success' },
  { value: 'archived', label: 'Archived', tone: 'warning' },
];

const articleCategories = [
  { value: 'news', label: 'News' },
  { value: 'product-updates', label: 'Product updates' },
  { value: 'health-safety', label: 'Health & safety' },
  { value: 'research', label: 'Research & science' },
  { value: 'guides', label: 'Guides & how-tos' },
  { value: 'case-studies', label: 'Case studies' },
  { value: 'events', label: 'Events' },
  { value: 'company', label: 'Company' },
];

/* ---------- orders & deliveries ---------- */
/** pending → confirmed → processing → shipped → delivered; cancelled / returned on the side */
const orderStatuses = [
  { value: 'pending', label: 'Pending', tone: 'accent', description: 'Received, not confirmed yet' },
  { value: 'confirmed', label: 'Confirmed', tone: 'info', description: 'Confirmed with the customer' },
  { value: 'processing', label: 'Processing', tone: 'info', description: 'Being packed, or partly shipped' },
  { value: 'shipped', label: 'Shipped', tone: 'warning', description: 'Everything is on its way' },
  { value: 'delivered', label: 'Delivered', tone: 'success', description: 'Customer has received it' },
  { value: 'cancelled', label: 'Cancelled', tone: 'neutral', description: 'Called off before delivery' },
  { value: 'returned', label: 'Returned', tone: 'danger', description: 'Sent back by the customer' },
];
const OPEN_ORDER_STATUSES = ['pending', 'confirmed', 'processing', 'shipped'];
/** Manual status changes allowed from each status (shipments move orders automatically too). */
const ORDER_TRANSITIONS = {
  pending: ['confirmed', 'processing', 'cancelled'],
  confirmed: ['pending', 'processing', 'shipped', 'cancelled'],
  processing: ['confirmed', 'shipped', 'delivered', 'cancelled'],
  shipped: ['processing', 'delivered', 'returned'],
  delivered: ['shipped', 'returned'],
  cancelled: ['pending'],
  returned: ['delivered'],
};

const orderSources = [
  { value: 'manual', label: 'Added by staff' },
  { value: 'website', label: 'Website' },
  { value: 'phone', label: 'Phone' },
  { value: 'email', label: 'Email' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'in_person', label: 'In person' },
];

const paymentStatuses = [
  { value: 'unpaid', label: 'Unpaid', tone: 'warning' },
  { value: 'partially_paid', label: 'Part paid', tone: 'info' },
  { value: 'paid', label: 'Paid', tone: 'success' },
  { value: 'refunded', label: 'Refunded', tone: 'neutral' },
];

const paymentMethods = [
  { value: 'cash_on_delivery', label: 'Cash on delivery' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'card', label: 'Card' },
  { value: 'online', label: 'Online checkout' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'other', label: 'Other' },
];

/**
 * US carriers. `group` is shown under the name in pickers. trackingUrl: '{n}' is replaced by the
 * tracking number (only where the carrier has a stable public tracking page); for the others staff
 * paste the link.
 */
const shipmentCarriers = [
  { value: 'ups', label: 'UPS', group: 'National parcel', trackingUrl: 'https://www.ups.com/track?tracknum={n}' },
  { value: 'fedex', label: 'FedEx', group: 'National parcel', trackingUrl: 'https://www.fedex.com/fedextrack/?trknbr={n}' },
  {
    value: 'usps',
    label: 'USPS',
    group: 'National parcel',
    trackingUrl: 'https://tools.usps.com/go/TrackConfirmAction?tLabels={n}',
  },
  {
    value: 'dhl',
    label: 'DHL Express',
    group: 'International',
    trackingUrl: 'https://www.dhl.com/us-en/home/tracking/tracking-express.html?submit=1&tracking-id={n}',
  },
  { value: 'ontrac', label: 'OnTrac', group: 'Regional parcel · West & East' },
  { value: 'lso', label: 'LSO (Lone Star Overnight)', group: 'Regional parcel · South & Southwest' },
  { value: 'speedee', label: 'Spee-Dee Delivery', group: 'Regional parcel · Midwest' },
  { value: 'gls_us', label: 'GLS US', group: 'Regional parcel · West' },
  { value: 'fedex_freight', label: 'FedEx Freight', group: 'Freight (LTL)' },
  { value: 'tforce', label: 'TForce Freight', group: 'Freight (LTL)' },
  { value: 'odfl', label: 'Old Dominion Freight Line', group: 'Freight (LTL)' },
  { value: 'estes', label: 'Estes Express Lines', group: 'Freight (LTL)' },
  { value: 'xpo', label: 'XPO', group: 'Freight (LTL)' },
  { value: 'saia', label: 'Saia', group: 'Freight (LTL)' },
  { value: 'rl', label: 'R+L Carriers', group: 'Freight (LTL)' },
  { value: 'abf', label: 'ABF Freight', group: 'Freight (LTL)' },
  { value: 'own', label: 'Our own delivery', group: 'Other' },
  { value: 'pickup', label: 'Customer pickup', group: 'Other' },
  { value: 'other', label: 'Other carrier', group: 'Other' },
];

const shipmentStatuses = [
  { value: 'pending', label: 'Preparing', tone: 'neutral' },
  { value: 'in_transit', label: 'In transit', tone: 'info' },
  { value: 'out_for_delivery', label: 'Out for delivery', tone: 'warning' },
  { value: 'delivered', label: 'Delivered', tone: 'success' },
  { value: 'failed', label: 'Delivery failed', tone: 'danger' },
  { value: 'returned', label: 'Returned', tone: 'danger' },
];
const ACTIVE_SHIPMENT_STATUSES = ['in_transit', 'out_for_delivery'];

const currencies = ['USD', 'EUR', 'GBP', 'CAD', 'AUD'];

/* ---------- product catalog (Phase 4) ---------- */
const productStatuses = [
  { value: 'draft', label: 'Draft', tone: 'neutral' },
  { value: 'published', label: 'Published', tone: 'success' },
  { value: 'archived', label: 'Archived', tone: 'warning' },
];

/** "Type" column of the Phase 1 Portfolio SKU Map; `brand` is where each one is used. */
const productTypes = [
  { value: 'dental-technology', label: 'Dental technology', brand: 'airguard' },
  { value: 'water-distillation', label: 'Water distillation', brand: 'king-hydrogen' },
  { value: 'premium-water', label: 'Premium water / wellness', brand: 'king-hydrogen' },
  { value: 'herbal-tea', label: 'Herbal tea / infusion', brand: 'arcane-herb' },
  { value: 'accessory', label: 'Accessory', brand: 'arcane-herb' },
];

/**
 * Specification labels already used in the Phase 1 documents, offered as suggestions in the
 * editor so the same spec is named the same way on every product (any label is allowed).
 * AirGuard: model pages + 2021 spec sheets; King Hydrogen: SimpleStill published specifications.
 */
const productSpecLabels = {
  airguard: [
    'Dimensions',
    'Positioning',
    'Lighting',
    'Camera',
    'Interface',
    'Image transfer',
    'Adjustable',
    'Guard',
    'Ergonomic',
    'Mounting',
    'Material',
    'Arm',
    'Clamp',
    'Shield',
    'Care',
    'Cleaning',
    "What's included",
  ],
  'king-hydrogen': [
    'Item #',
    'Width',
    'Depth',
    'Height (120V)',
    'Height (240V)',
    'Machine weight',
    'Shipping weight',
    'Current draw 120V',
    'Current draw 240V',
    'Total wattage',
    'Output rate',
    'Warranty',
  ],
  'arcane-herb': [],
};

/* ---------- sales pipeline (Phase 4) ---------- */
/** Same stages for every brand. probability (%) weights the pipeline value. */
const dealStages = [
  { value: 'new', label: 'New', tone: 'accent', probability: 10, description: 'Just came in, not contacted yet' },
  { value: 'qualified', label: 'Qualified', tone: 'info', probability: 25, description: 'Real need and budget confirmed' },
  { value: 'demo_scheduled', label: 'Demo scheduled', tone: 'info', probability: 40, description: 'A demo is booked' },
  { value: 'proposal_sent', label: 'Proposal sent', tone: 'warning', probability: 60, description: 'Price or proposal shared' },
  { value: 'negotiation', label: 'Negotiation', tone: 'warning', probability: 80, description: 'Discussing terms' },
  { value: 'won', label: 'Won', tone: 'success', probability: 100, description: 'The customer bought' },
  { value: 'lost', label: 'Lost', tone: 'neutral', probability: 0, description: "The customer didn't buy" },
];
const OPEN_DEAL_STAGES = ['new', 'qualified', 'demo_scheduled', 'proposal_sent', 'negotiation'];

const dealSources = [
  { value: 'website', label: 'Website' },
  { value: 'phone', label: 'Phone' },
  { value: 'email', label: 'Email' },
  { value: 'referral', label: 'Referral' },
  { value: 'event', label: 'Event / trade show' },
  { value: 'marketing', label: 'Marketing lead' },
  { value: 'manual', label: 'Added by staff' },
];

const dealLostReasons = [
  { value: 'price', label: 'Price' },
  { value: 'timing', label: 'Timing / not now' },
  { value: 'competitor', label: 'Went with a competitor' },
  { value: 'no_response', label: 'No response' },
  { value: 'not_a_fit', label: 'Not a fit' },
  { value: 'other', label: 'Other' },
];

/** new → contacted → qualified → converted (sent to sales); disqualified on the side */
const leadStatuses = [
  { value: 'new', label: 'New', tone: 'accent' },
  { value: 'contacted', label: 'Contacted', tone: 'info' },
  { value: 'qualified', label: 'Qualified', tone: 'success' },
  { value: 'converted', label: 'Sent to sales', tone: 'success' },
  { value: 'disqualified', label: 'Disqualified', tone: 'neutral' },
];
const OPEN_LEAD_STATUSES = ['new', 'contacted', 'qualified'];

/** draft → scheduled → sending → sent | failed */
const proposalStatuses = [
  { value: 'draft', label: 'Draft', tone: 'neutral' },
  { value: 'scheduled', label: 'Scheduled', tone: 'info' },
  { value: 'sending', label: 'Sending', tone: 'info' },
  { value: 'sent', label: 'Sent', tone: 'success' },
  { value: 'failed', label: 'Not sent', tone: 'danger' },
];

const leadSources = [
  { value: 'website', label: 'Website' },
  { value: 'newsletter', label: 'Newsletter' },
  { value: 'event', label: 'Event / trade show' },
  { value: 'referral', label: 'Referral' },
  { value: 'social', label: 'Social media' },
  { value: 'advertising', label: 'Advertising' },
  { value: 'phone', label: 'Phone' },
  { value: 'email', label: 'Email' },
  { value: 'import', label: 'CSV import' },
  { value: 'manual', label: 'Added by staff' },
];

module.exports = {
  values,
  brands,
  contactSources,
  bookingTypes,
  bookingStatuses,
  bookingSources,
  OPEN_BOOKING_STATUSES,
  ticketStatuses,
  ticketPriorities,
  ticketCategories,
  ticketChannels,
  OPEN_TICKET_STATUSES,
  subscriptionStatuses,
  subscriptionSources,
  inquiryStatuses,
  OPEN_INQUIRY_STATUSES,
  inquiryChannels,
  inboxIcons,
  inboxColors,
  bookStatuses,
  articleStatuses,
  articleCategories,
  orderStatuses,
  OPEN_ORDER_STATUSES,
  ORDER_TRANSITIONS,
  orderSources,
  paymentStatuses,
  paymentMethods,
  shipmentCarriers,
  shipmentStatuses,
  ACTIVE_SHIPMENT_STATUSES,
  currencies,
  productStatuses,
  productTypes,
  productSpecLabels,
  dealStages,
  OPEN_DEAL_STAGES,
  dealSources,
  dealLostReasons,
  leadStatuses,
  OPEN_LEAD_STATUSES,
  leadSources,
  proposalStatuses,
};

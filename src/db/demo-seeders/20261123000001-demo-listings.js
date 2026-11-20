'use strict';

/**
 * Demo records for listings that are still empty: each inquiry inbox (product, orders,
 * partnerships, general, email) and the newsletter. A listing that already has records is
 * left alone, so it's safe to run again.
 *
 *   npx sequelize-cli db:seed --seeders-path src/db/demo-seeders --seed 20261123000001-demo-listings.js
 *
 * US customers with @customers.example.test addresses (easy to spot; `down` removes them).
 * No emails are sent: rows are written directly.
 */
const crypto = require('crypto');

const DOMAIN = 'customers.example.test';
const HOUR = 36e5;
const DAY = 24 * HOUR;

/** [first, last, organization, job title, phone] */
const PEOPLE = {
  rachel: ['Rachel', 'Bennett', 'Lakeside Family Dentistry', 'Practice Owner', '(630) 555-0142'],
  marcus: ['Marcus', 'Lee', 'Evergreen Dental Group', 'Office Manager', '(312) 555-0187'],
  olivia: ['Olivia', 'Carter', null, null, '(773) 555-0119'],
  daniel: ['Daniel', 'Brooks', 'Brooks Orthodontics', 'Orthodontist', '(847) 555-0163'],
  jason: ['Jason', 'Miller', null, null, '(708) 555-0131'],
  priya: ['Priya', 'Shah', 'Brightview Pediatric Dentistry', 'Practice Manager', '(331) 555-0175'],
  robert: ['Robert', 'Hughes', 'Hughes Wellness Center', 'Director', '(815) 555-0108'],
  thomas: ['Thomas', 'Wright', 'Cascade Dental Supply', 'VP, Business Development', '(503) 555-0156'],
  angela: ['Angela', 'Brooks', 'Summit Dental Partners', 'Procurement Lead', '(469) 555-0124'],
  kevin: ['Kevin', 'Nguyen', 'Midwest Health Journal', 'Reporter', '(414) 555-0190'],
  sarah: ['Sarah', 'Johnson', null, null, '(219) 555-0137'],
  growth: ['Growth', 'Team', 'RankFast SEO', null, null],
  emily: ['Emily', 'Davis', 'Northshore Smiles', 'Office Manager', '(224) 555-0171'],
};

/**
 * Inquiries per inbox. at = hours ago it arrived. messages: [type, hoursAgo, body]
 * types: c = customer, s = staff reply, n = internal note.
 */
const INQUIRIES = {
  product: [
    {
      who: 'rachel',
      subject: 'Quote for 3 AirGuard XP units for our new office',
      channel: 'web',
      status: 'new',
      priority: 'high',
      brand: 'airguard',
      product: 'AirGuard XP',
      at: 5,
      assign: 0,
      messages: [
        [
          'c',
          5,
          "Hi, we're opening a second location in Naperville next month with three operatories. Could you send a quote for three AirGuard XP units, including installation and filters for the first year?",
        ],
      ],
    },
    {
      who: 'marcus',
      subject: 'Does the AirGuard LT fit a standard operatory chair?',
      channel: 'phone',
      status: 'open',
      priority: 'normal',
      brand: 'airguard',
      product: 'AirGuard LT',
      at: 30,
      assign: 0,
      followUp: 20,
      messages: [
        [
          'c',
          30,
          'Called in asking whether the LT arm reaches across an A-dec 500 chair, and how much floor space it needs.',
        ],
        [
          's',
          26,
          'Hi Marcus, the LT arm extends 40 inches and works with A-dec 500 chairs. The base needs about 2 x 2 ft. I can bring a unit by for a quick fit check next week if that helps.',
        ],
        ['n', 25, 'Interested in 2 units. Wants a fit check before ordering; offered Tue or Thu.'],
      ],
    },
    {
      who: 'olivia',
      subject: 'Pricing for the King Hydrogen SimpleStill',
      channel: 'email',
      status: 'pending',
      priority: 'normal',
      brand: 'king-hydrogen',
      product: 'SimpleStill',
      at: 72,
      assign: 1,
      messages: [
        ['c', 72, "What's the price of the SimpleStill and how long does shipping to Chicago take?"],
        [
          's',
          70,
          'Hi Olivia, the SimpleStill ships within 3 weeks of ordering, and delivery to Chicago is usually 2-3 business days after that. Would you like me to put an order together for you?',
        ],
      ],
    },
    {
      who: 'daniel',
      subject: 'Demo for our orthodontic practice',
      channel: 'web',
      status: 'resolved',
      priority: 'normal',
      brand: 'airguard',
      product: 'AirGuard XP',
      at: 240,
      assign: 0,
      resolved: 200,
      messages: [
        ['c', 240, 'We would like to see the XP in action before deciding. Do you do in-office demos in the north suburbs?'],
        [
          's',
          236,
          'Absolutely, Daniel. I have booked an in-office demo for you; you will get a calendar confirmation shortly.',
        ],
        ['c', 210, 'Thanks, the demo was great. We will be in touch about an order.'],
      ],
    },
  ],
  orders: [
    {
      who: 'jason',
      subject: 'Where is my order? Placed two weeks ago',
      channel: 'email',
      status: 'open',
      priority: 'high',
      order: 'SQ-10482',
      at: 48,
      assign: 1,
      followUp: -3,
      messages: [
        ['c', 48, 'I ordered replacement filters two weeks ago and still have no tracking number. Order SQ-10482.'],
        [
          's',
          44,
          'Sorry for the wait, Jason. I have asked the warehouse for an update and will send your tracking number today.',
        ],
        ['n', 43, 'Warehouse says it was packed but not handed to UPS yet. Chase tomorrow morning.'],
      ],
    },
    {
      who: 'priya',
      subject: 'Filter replacement schedule for the AirGuard XP',
      channel: 'web',
      status: 'new',
      priority: 'normal',
      brand: 'airguard',
      product: 'AirGuard XP',
      at: 8,
      assign: 1,
      messages: [
        [
          'c',
          8,
          'How often should we replace the HEPA and carbon filters on our XP units, and can we set up automatic deliveries?',
        ],
      ],
    },
    {
      who: 'robert',
      subject: 'Wrong power cord in the box',
      channel: 'phone',
      status: 'resolved',
      priority: 'normal',
      brand: 'king-hydrogen',
      product: 'Aurora',
      order: 'SQ-10377',
      at: 300,
      assign: 1,
      resolved: 260,
      messages: [
        ['c', 300, 'Our Aurora arrived with the wrong power cord, so we cannot plug it in.'],
        ['s', 296, 'So sorry about that, Robert. A replacement cord is going out today by UPS 2nd Day Air at no charge.'],
        ['c', 262, 'Cord arrived and everything works. Thank you!'],
      ],
    },
  ],
  partnerships: [
    {
      who: 'thomas',
      subject: 'Distribution partnership for the Pacific Northwest',
      channel: 'email',
      status: 'open',
      priority: 'normal',
      at: 96,
      assign: 0,
      followUp: 48,
      messages: [
        [
          'c',
          96,
          'Cascade Dental Supply serves 400+ practices in Oregon and Washington. We would like to discuss carrying the AirGuard line. Who should we talk to about distributor pricing?',
        ],
        [
          's',
          90,
          "Hi Thomas, thanks for reaching out. I'll set up a call with our sales director. What times work for you next week?",
        ],
      ],
    },
    {
      who: 'angela',
      subject: 'Group pricing for 12 DSO locations',
      channel: 'web',
      status: 'new',
      priority: 'high',
      brand: 'airguard',
      at: 3,
      assign: null,
      messages: [
        [
          'c',
          3,
          'Summit Dental Partners is standardizing aerosol control across 12 locations in Texas. Can you share volume pricing and lead times for 24-30 units?',
        ],
      ],
    },
  ],
  general: [
    {
      who: 'kevin',
      subject: 'Media request: indoor air quality in dental offices',
      channel: 'email',
      status: 'new',
      priority: 'normal',
      at: 20,
      assign: 0,
      messages: [
        [
          'c',
          20,
          "I'm writing a feature on indoor air quality in dental offices and would love a short interview with your founder. Deadline is next Friday.",
        ],
      ],
    },
    {
      who: 'sarah',
      subject: 'Field technician openings?',
      channel: 'web',
      status: 'closed',
      priority: 'low',
      at: 500,
      assign: 1,
      resolved: 480,
      messages: [
        ['c', 500, 'Are you hiring field service technicians in the Chicago area?'],
        [
          's',
          490,
          'Thanks for your interest, Sarah. We have no open technician roles right now, but we will keep your details on file.',
        ],
      ],
    },
    {
      who: 'growth',
      subject: 'Get your website to #1 on Google',
      channel: 'web',
      status: 'spam',
      priority: 'low',
      at: 60,
      assign: null,
      messages: [['c', 60, 'We can rank airguardhealth.com #1 on Google in 30 days. Reply for a free audit!']],
    },
  ],
  email: [
    {
      who: 'emily',
      subject: 'Question about the AirGuard MP warranty',
      channel: 'email',
      status: 'new',
      priority: 'normal',
      brand: 'airguard',
      product: 'AirGuard MP',
      at: 2,
      assign: 1,
      messages: [['c', 2, 'Hello, what does the AirGuard MP warranty cover, and is an extended warranty available?']],
    },
  ],
};

/** [first, last, status, source, daysAgo, contactKey?, reason?] */
const SUBSCRIBERS = [
  ['Rachel', 'Bennett', 'subscribed', 'website', 2, 'rachel'],
  ['Marcus', 'Lee', 'subscribed', 'event', 9, 'marcus'],
  ['Hannah', 'Price', 'subscribed', 'website', 14],
  ['Chris', 'Walker', 'subscribed', 'checkout', 21],
  ['Megan', 'Foster', 'subscribed', 'website', 27],
  ['Andrew', 'Kim', 'subscribed', 'import', 40],
  ['Lauren', 'Scott', 'subscribed', 'manual', 45],
  ['Brian', 'Murphy', 'unsubscribed', 'website', 52, null, 'Too many emails'],
  ['Nicole', 'Turner', 'subscribed', 'checkout', 58],
  ['Steven', 'Reed', 'unsubscribed', 'event', 66, null, 'No longer relevant to me'],
];

const emailOf = (first, last) => `${first}.${last}@${DOMAIN}`.toLowerCase();

module.exports = {
  async up(queryInterface) {
    const q = (sql, replacements) => queryInterface.sequelize.query(sql, { replacements });
    const now = Date.now();
    const ago = (h) => new Date(now - h * HOUR);

    // staff who can work inquiries (super admins first, then support/sales)
    const [staff] = await q(`
      SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
       WHERE u.is_active AND u.email <> 'admin@airguard.local' -- the built-in System account
         AND ('*' = ANY(r.permissions) OR 'inquiries:update' = ANY(r.permissions) OR 'inquiries:*' = ANY(r.permissions))
       ORDER BY array_position(ARRAY['super-admin','operations-manager','sales-manager','support-agent','sales-executive']::text[], r.slug), u.created_at`);
    const staffId = (i) => (i === null || i === undefined || !staff.length ? null : staff[i % staff.length].id);

    const contactIds = {};
    const contactFor = async (key) => {
      if (contactIds[key]) return contactIds[key];
      const [first, last, org, title, phone] = PEOPLE[key];
      let orgId = null;
      if (org) {
        const [[row]] = await q(
          `INSERT INTO organizations (name, created_at, updated_at) VALUES (:org, now(), now())
           ON CONFLICT (lower(name)) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
          { org }
        );
        orgId = row.id;
      }
      const email = emailOf(first, last);
      const [[c]] = await q(
        `INSERT INTO contacts (first_name, last_name, email, phone, job_title, organization_id, source, created_at, updated_at)
         VALUES (:first, :last, :email, :phone, :title, :orgId, 'website', now(), now())
         ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id`,
        { first, last, email, phone, title, orgId }
      );
      contactIds[key] = c.id;
      return c.id;
    };

    // ---- inquiries: only inboxes that are still empty
    const [inboxes] = await q(
      `SELECT i.id, i.key, COUNT(q.id)::int AS n FROM inquiry_inboxes i LEFT JOIN inquiries q ON q.inbox_id = i.id GROUP BY i.id, i.key`
    );
    for (const inbox of inboxes) {
      const list = INQUIRIES[inbox.key];
      if (!list || inbox.n > 0) continue;
      for (const item of list) {
        const contactId = await contactFor(item.who);
        const assigneeId = staffId(item.assign);
        const firstStaff = item.messages.find(([t]) => t === 's');
        const last = item.messages[item.messages.length - 1];
        const [[inq]] = await q(
          `INSERT INTO inquiries (inbox_id, subject, contact_id, channel, status, priority, brand, product_name, order_number, assignee_id,
                                  follow_up_at, first_response_at, last_message_at, resolved_at, created_at, updated_at)
           VALUES (:inbox, :subject, :contact, :channel, :status, :priority, :brand, :product, :order, :assignee,
                   :followUp, :firstResponse, :lastMessage, :resolved, :created, :lastMessage) RETURNING id`,
          {
            inbox: inbox.id,
            subject: item.subject,
            contact: contactId,
            channel: item.channel,
            status: item.status,
            priority: item.priority,
            brand: item.brand || null,
            product: item.product || null,
            order: item.order || null,
            assignee: assigneeId,
            followUp: item.followUp !== undefined ? new Date(now + item.followUp * HOUR) : null,
            firstResponse: firstStaff ? ago(firstStaff[1]) : null,
            lastMessage: ago(last[1]),
            resolved: item.resolved ? ago(item.resolved) : null,
            created: ago(item.at),
          }
        );
        for (const [type, h, body] of item.messages) {
          await q(
            `INSERT INTO inquiry_messages (inquiry_id, author_type, author_id, body, is_internal, channel, created_at)
             VALUES (:inquiry, :type, :author, :body, :internal, :channel, :at)`,
            {
              inquiry: inq.id,
              type: type === 'c' ? 'customer' : 'staff',
              author: type === 'c' ? null : assigneeId || staffId(0),
              body,
              internal: type === 'n',
              channel: type === 'c' ? item.channel : type === 's' ? 'email' : null,
              at: ago(h),
            }
          );
        }
      }
    }

    // ---- newsletter: only when there are no subscribers yet
    const [[{ subs }]] = await q('SELECT COUNT(*)::int AS subs FROM newsletter_subscriptions');
    if (subs === 0) {
      for (const [first, last, status, source, days, contactKey, reason] of SUBSCRIBERS) {
        const subscribedAt = new Date(now - days * DAY);
        await q(
          `INSERT INTO newsletter_subscriptions (email, first_name, contact_id, status, source, subscribed_at, unsubscribed_at, unsubscribe_reason, unsubscribe_token, created_at, updated_at)
           VALUES (:email, :first, :contact, :status, :source, :subscribedAt, :unsubscribedAt, :reason, :token, :subscribedAt, now())`,
          {
            email: emailOf(first, last),
            first,
            contact: contactKey ? await contactFor(contactKey) : null,
            status,
            source,
            subscribedAt,
            unsubscribedAt: status === 'unsubscribed' ? new Date(subscribedAt.getTime() + 10 * DAY) : null,
            reason: reason || null,
            token: crypto.randomBytes(24).toString('hex'),
          }
        );
      }
    }
  },

  async down(queryInterface) {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q(`DELETE FROM newsletter_subscriptions WHERE email LIKE '%@${DOMAIN}'`);
    await q(`DELETE FROM inquiries WHERE contact_id IN (SELECT id FROM contacts WHERE email LIKE '%@${DOMAIN}')`);
    await q(`DELETE FROM contacts WHERE email LIKE '%@${DOMAIN}'
              AND id NOT IN (SELECT contact_id FROM orders UNION SELECT contact_id FROM bookings UNION SELECT contact_id FROM support_tickets)`);
    const orgs = [
      ...new Set(
        Object.values(PEOPLE)
          .map((p) => p[2])
          .filter(Boolean)
      ),
    ]
      .map((o) => `'${o.replace(/'/g, "''")}'`)
      .join(',');
    await q(
      `DELETE FROM organizations WHERE name IN (${orgs}) AND id NOT IN (SELECT organization_id FROM contacts WHERE organization_id IS NOT NULL)`
    );
  },
};

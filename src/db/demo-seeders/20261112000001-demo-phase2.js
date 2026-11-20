'use strict';

/**
 * Optional sample data for demos, support and the newsletter: `npm run db:seed:demo`.
 * Everything uses @demo.airguard.local / @example.test addresses so it's easy to spot and undo.
 * Run after 20261111000001-demo-users (owners/assignees come from the demo team).
 */
const DAY = 864e5;

const CONTACTS = [
  ['Amina', 'Raza', 'Smile Dental Studio', 'Practice Manager'],
  ['Hassan', 'Javed', 'Bright Smiles Clinic', 'Dentist'],
  ['Laura', 'Chen', 'Harbor Family Dentistry', 'Office Manager'],
  ['Daniel', 'Ortiz', 'Ortiz Orthodontics', 'Orthodontist'],
  ['Mehwish', 'Anwar', null, null],
  ['Peter', 'Grant', 'Grant Wellness', 'Owner'],
  ['Sofia', 'Martins', null, null],
  ['Khalid', 'Usman', 'Lahore Dental Care', 'Clinic Director'],
];

const iso = (ms) => new Date(ms);

module.exports = {
  async up(queryInterface) {
    const q = (sql, replacements) => queryInterface.sequelize.query(sql, { replacements });
    const [[{ count }]] = await q(`SELECT COUNT(*)::int AS count FROM contacts WHERE email LIKE '%@example.test'`);
    if (count > 0) return;

    const [staff] = await q(
      `SELECT u.id, r.slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.email LIKE '%@demo.airguard.local' AND u.is_active`
    );
    const bySlug = (slug) => staff.filter((s) => s.slug === slug).map((s) => s.id);
    const sales = [...bySlug('sales-manager'), ...bySlug('sales-executive')];
    const support = bySlug('support-agent');
    const pick = (list, i) => (list.length ? list[i % list.length] : null);
    const now = Date.now();

    // organizations + contacts
    const contactIds = [];
    for (const [i, [first, last, org, title]] of CONTACTS.entries()) {
      let orgId = null;
      if (org) {
        const [[row]] = await q(
          `INSERT INTO organizations (name, created_at, updated_at) VALUES (:org, now(), now())
           ON CONFLICT (lower(name)) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
          { org }
        );
        orgId = row.id;
      }
      const [[c]] = await q(
        `INSERT INTO contacts (first_name, last_name, email, phone, job_title, organization_id, source, created_at, updated_at)
         VALUES (:first, :last, :email, :phone, :title, :orgId, :source, :at, :at) RETURNING id`,
        {
          first,
          last,
          email: `${first}.${last}@example.test`.toLowerCase(),
          phone: `+1 555 01${String(10 + i)}`,
          title,
          orgId,
          source: i % 3 === 0 ? 'phone' : 'website',
          at: iso(now - (20 - i) * DAY),
        }
      );
      contactIds.push(c.id);
    }

    // demo bookings across the lifecycle
    const at = (days, hour) => {
      const d = new Date(now + days * DAY);
      d.setHours(hour, 0, 0, 0);
      return d;
    };
    const bookings = [
      {
        c: 0,
        brand: 'airguard',
        product: 'AirGuard XP',
        type: 'in_person',
        status: 'scheduled',
        when: at(1, 11),
        loc: '14 Mall Road, Lahore',
      },
      {
        c: 1,
        brand: 'airguard',
        product: 'AirGuard MP',
        type: 'virtual',
        status: 'scheduled',
        when: at(2, 15),
        loc: 'https://meet.example.test/airguard-demo',
      },
      {
        c: 2,
        brand: 'airguard',
        product: 'AirGuard CH',
        type: 'virtual',
        status: 'requested',
        pref: 'Weekday mornings',
        msg: 'We have 3 small operatories. Would CH fit?',
      },
      {
        c: 3,
        brand: 'king-hydrogen',
        product: 'Monarch',
        type: 'phone',
        status: 'requested',
        pref: 'After 4pm',
        msg: 'Interested in units for our waiting room.',
      },
      {
        c: 4,
        brand: 'king-hydrogen',
        product: 'Aurora',
        type: 'virtual',
        status: 'completed',
        when: at(-3, 12),
        outcome: 'Liked the programmable modes. Sending a quote.',
      },
      { c: 5, brand: 'arcane-herb', product: 'T19 Immune Defense', type: 'in_person', status: 'no_show', when: at(-2, 10) },
      {
        c: 6,
        brand: 'airguard',
        product: 'AirGuard LT',
        type: 'virtual',
        status: 'cancelled',
        reason: 'Postponed to next quarter',
      },
      {
        c: 7,
        brand: 'airguard',
        product: 'AirGuard XP',
        type: 'in_person',
        status: 'scheduled',
        when: at(0, 16),
        loc: 'Lahore Dental Care, DHA',
      },
    ];
    for (const [i, b] of bookings.entries()) {
      await q(
        `INSERT INTO bookings (contact_id, brand, product_name, type, status, source, preferred_time, scheduled_at, duration_minutes, location,
                               owner_id, customer_message, outcome, cancel_reason, completed_at, created_at, updated_at)
         VALUES (:contact, :brand, :product, :type, :status, :source, :pref, :when, 45, :loc, :owner, :msg, :outcome, :reason, :completed, :created, :created)`,
        {
          contact: contactIds[b.c],
          brand: b.brand,
          product: b.product,
          type: b.type,
          status: b.status,
          source: i % 2 ? 'website' : 'phone',
          pref: b.pref || null,
          when: b.when || null,
          loc: b.loc || null,
          owner: b.status === 'requested' ? null : pick(sales, i),
          msg: b.msg || null,
          outcome: b.outcome || null,
          reason: b.reason || null,
          completed: b.status === 'completed' ? b.when : null,
          created: iso(now - (10 - i) * DAY),
        }
      );
    }

    // support tickets with conversations
    const tickets = [
      {
        c: 0,
        subject: 'Filter indicator stays red after replacement',
        cat: 'technical',
        pri: 'high',
        status: 'open',
        brand: 'airguard',
        thread: [
          ['customer', 'We replaced the HEPA filter yesterday but the indicator is still red.'],
          ['staff', 'Thanks Amina. Please hold the reset button for 5 seconds with the unit on.'],
          ['customer', 'Tried that, still red.'],
        ],
      },
      {
        c: 3,
        subject: 'Delivery date for Monarch order',
        cat: 'order',
        pri: 'normal',
        status: 'pending',
        brand: 'king-hydrogen',
        thread: [
          ['customer', 'When will my Monarch unit ship?'],
          ['staff', 'It leaves our warehouse on Friday. You will get tracking by email.'],
        ],
      },
      {
        c: 5,
        subject: 'Unit making a clicking noise',
        cat: 'warranty',
        pri: 'urgent',
        status: 'new',
        brand: 'airguard',
        thread: [['customer', 'Our AirGuard XP started clicking loudly this morning. Is it safe to keep running?']],
      },
      {
        c: 6,
        subject: 'Copy of invoice',
        cat: 'billing',
        pri: 'low',
        status: 'resolved',
        brand: null,
        thread: [
          ['customer', 'Could you resend the invoice for my last order?'],
          ['staff', 'Sent to your email just now.'],
          ['customer', 'Got it, thank you!'],
        ],
      },
      {
        c: 1,
        subject: 'Which tea helps with sleep?',
        cat: 'question',
        pri: 'normal',
        status: 'new',
        brand: 'arcane-herb',
        thread: [['customer', 'Which of your teas would you recommend for better sleep?']],
      },
    ];
    for (const [i, t] of tickets.entries()) {
      const created = now - (6 - i) * DAY;
      const assignee = t.status === 'new' ? null : pick(support, i);
      const [[row]] = await q(
        `INSERT INTO support_tickets (subject, contact_id, brand, category, priority, status, channel, assignee_id, first_response_at, last_message_at, resolved_at, created_at, updated_at)
         VALUES (:subject, :contact, :brand, :cat, :pri, :status, :channel, :assignee, :first, :last, :resolved, :created, :created) RETURNING id`,
        {
          subject: t.subject,
          contact: contactIds[t.c],
          brand: t.brand,
          cat: t.cat,
          pri: t.pri,
          status: t.status,
          channel: i % 2 ? 'web' : 'email',
          assignee,
          first: t.thread.some(([who]) => who === 'staff') ? iso(created + 2 * 3600e3) : null,
          last: iso(created + t.thread.length * 3 * 3600e3),
          resolved: t.status === 'resolved' ? iso(created + 10 * 3600e3) : null,
          created: iso(created),
        }
      );
      for (const [j, [who, body]] of t.thread.entries()) {
        await q(
          `INSERT INTO ticket_messages (ticket_id, author_type, author_id, body, is_internal, created_at) VALUES (:ticket, :who, :author, :body, false, :at)`,
          { ticket: row.id, who, author: who === 'staff' ? assignee : null, body, at: iso(created + j * 3 * 3600e3) }
        );
      }
    }

    // newsletter: ~60 sign-ups over the last 45 days, a few unsubscribes
    const sources = ['website', 'website', 'website', 'checkout', 'event'];
    for (let i = 0; i < 60; i += 1) {
      const subscribed = now - Math.floor(((i * 37) % 45) * DAY + (i % 7) * 3600e3);
      const unsub = i % 9 === 4;
      await q(
        `INSERT INTO newsletter_subscriptions (email, first_name, status, source, subscribed_at, unsubscribed_at, unsubscribe_reason, unsubscribe_token, created_at, updated_at)
         VALUES (:email, :name, :status, :source, :sub, :unsubAt, :reason, substr(md5(random()::text) || md5(random()::text), 1, 48), :sub, now())`,
        {
          email: `reader${i + 1}@example.test`,
          name: i % 3 ? `Reader ${i + 1}` : null,
          status: unsub ? 'unsubscribed' : 'subscribed',
          source: sources[i % sources.length],
          sub: iso(subscribed),
          unsubAt: unsub ? iso(Math.min(now, subscribed + 5 * DAY)) : null,
          reason: unsub ? 'Too many emails' : null,
        }
      );
    }
  },

  async down(queryInterface) {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q(`DELETE FROM newsletter_subscriptions WHERE email LIKE '%@example.test'`);
    await q(`DELETE FROM support_tickets WHERE contact_id IN (SELECT id FROM contacts WHERE email LIKE '%@example.test')`);
    await q(`DELETE FROM bookings WHERE contact_id IN (SELECT id FROM contacts WHERE email LIKE '%@example.test')`);
    await q(`DELETE FROM contacts WHERE email LIKE '%@example.test'`);
  },
};

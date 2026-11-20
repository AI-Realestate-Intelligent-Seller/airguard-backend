const request = require('supertest');
const app = require('../../src/app');
const config = require('../../src/config/config');
const setupTestDB = require('../setup/setupTestDB');
const { Contact, Inquiry, InquiryInbox, InquiryMessage } = require('../../src/models');
const { outbox } = require('../../src/services/email.service');
const { actingAs } = require('../fixtures/user.fixture');

setupTestDB();
beforeEach(() => {
  outbox.length = 0;
});

const sent = (template) => outbox.filter((m) => m.template === template);
const XP = { name: 'AirGuard XP', brand: 'airguard', sku: 'AG-XP', quantity: 3, unitPrice: 150000 };
const FILTER = { name: 'HEPA filter pack', brand: 'airguard', quantity: 2, unitPrice: 12500.5, discount: 1000 };

const newOrder = (who, body = {}) =>
  who
    .post('/api/v1/orders')
    .send({
      contact: { firstName: 'Omar', lastName: 'Ali', email: 'omar@clinic.test', organizationName: 'Smile Dental' },
      items: [XP, FILTER],
      shippingFee: 2000,
      discountTotal: 5000,
      ...body,
    })
    .expect(201);

describe('Orders', () => {
  test('record an order: totals, owner, customer, link to the inquiry, confirmation email, list + stats', async () => {
    const manager = await actingAs('sales-manager');
    const inbox = await InquiryInbox.findOne({ where: { key: 'product' } });
    const contact = await Contact.create({ firstName: 'Hina', email: 'hina@clinic.test' });
    const inquiry = await Inquiry.create({ inboxId: inbox.id, subject: 'Quote for XP', contactId: contact.id });

    // from the inquiry, without picking the customer again
    const res = await newOrder(manager, {
      contact: undefined,
      inquiryId: inquiry.id,
      status: 'confirmed',
      notifyCustomer: true,
      paymentMethod: 'bank_transfer',
      amountPaid: 100000,
      shippingAddress: { name: 'Hina', line1: '12 Mall Road', city: 'Lahore', country: 'Pakistan' },
    });
    const order = res.body;
    expect(order).toMatchObject({
      reference: 'ORD-0001',
      status: 'confirmed',
      currency: 'USD',
      contact: { id: contact.id },
      owner: { id: manager.user.id },
      subtotal: 474001, // 3 × 150000 + (2 × 12500.5 − 1000)
      discountTotal: 5000,
      shippingFee: 2000,
      total: 471001,
      amountPaid: 100000,
      balanceDue: 371001,
      paymentStatus: 'partially_paid',
      inquiry: { id: inquiry.id, reference: 'INQ-0001', inbox: { key: 'product' } },
      fulfilment: { totalUnits: 5, shippedUnits: 0 },
      emailed: true,
    });
    expect(order.items.map((i) => [i.name, i.lineTotal, i.unshipped])).toEqual([
      ['AirGuard XP', 450000, 3],
      ['HEPA filter pack', 24001, 2],
    ]);
    expect(order.confirmedAt).toBeTruthy();
    expect(sent('orderConfirmed').map((m) => m.to)).toEqual(['hina@clinic.test']);
    expect(sent('orderConfirmed')[0].html).toContain('USD 471,001');
    expect(await InquiryMessage.count({ where: { inquiryId: inquiry.id, authorType: 'system' } })).toBe(1);

    await newOrder(manager, { status: 'pending' }); // ORD-0002 for Omar
    const list = await manager.get('/api/v1/orders?status=open').expect(200);
    expect(list.body.results.map((o) => o.reference)).toEqual(['ORD-0002', 'ORD-0001']);
    expect((await manager.get('/api/v1/orders?search=hepa').expect(200)).body.totalResults).toBe(2);
    expect((await manager.get('/api/v1/orders?search=ord-2').expect(200)).body.results[0].contact.firstName).toBe('Omar');
    expect((await manager.get('/api/v1/orders?search=smile').expect(200)).body.totalResults).toBe(1);
    expect((await manager.get('/api/v1/orders?brand=king-hydrogen').expect(200)).body.totalResults).toBe(0);
    expect((await manager.get(`/api/v1/orders?inquiryId=${inquiry.id}`).expect(200)).body.totalResults).toBe(1);
    expect((await manager.get('/api/v1/orders?paymentStatus=due').expect(200)).body.totalResults).toBe(2);

    const stats = await manager.get('/api/v1/orders/stats').expect(200);
    expect(stats.body).toMatchObject({
      toConfirm: 1,
      toShip: 1,
      inTransit: 0,
      paymentDue: 2,
      mine: 2,
      revenueMonth: [{ currency: 'USD', total: 942002, count: 2 }],
    });

    // global search finds orders
    const search = await manager.get('/api/v1/search?q=ORD-0001').expect(200);
    expect(search.body.results.some((r) => r.type === 'order' && r.url === `/orders/${order.id}`)).toBe(true);
  });

  test('shipments: partial → processing, the rest → shipped, delivered → delivered; tracking emails; no over-shipping', async () => {
    const manager = await actingAs('sales-manager');
    const { body: order } = await newOrder(manager, { status: 'confirmed' });
    const [xp, filters] = order.items;

    // first box: 2 of the XP units, DHL tracking link filled in automatically
    const first = await manager
      .post(`/api/v1/orders/${order.id}/shipments`)
      .send({
        carrier: 'dhl',
        trackingNumber: '1234 567',
        items: [{ orderItemId: xp.id, quantity: 2 }],
        notifyCustomer: true,
        estimatedDelivery: '2026-11-20',
      })
      .expect(201);
    expect(first.body).toMatchObject({
      status: 'processing',
      fulfilment: { totalUnits: 5, shippedUnits: 2 },
      emailed: true,
    });
    const shipment = first.body.shipments[0];
    expect(shipment).toMatchObject({
      carrier: 'dhl',
      status: 'in_transit',
      trackingUrl: 'https://www.dhl.com/us-en/home/tracking/tracking-express.html?submit=1&tracking-id=1234%20567',
    });
    expect(shipment.shippedAt).toBeTruthy();
    const email = sent('orderShipped')[0];
    expect(email.subject).toMatch(/^Part of your order ORD-0001/);
    expect(email.html).toContain('Track your parcel');
    expect(email.html).toContain('AirGuard XP');
    expect(email.html).not.toContain('HEPA filter pack');

    // can't ship more than what's left
    await manager
      .post(`/api/v1/orders/${order.id}/shipments`)
      .send({ carrier: 'usps', items: [{ orderItemId: xp.id, quantity: 2 }] })
      .expect(400);

    // the rest (default = everything not shipped yet), being prepared first
    outbox.length = 0;
    const second = await manager
      .post(`/api/v1/orders/${order.id}/shipments`)
      .send({ carrier: 'speedee', status: 'pending' })
      .expect(201);
    expect(second.body.emailed).toBe(false); // nothing the customer can track yet
    const prepared = second.body.shipments[1];
    expect(prepared.items).toEqual([
      { orderItemId: xp.id, quantity: 1 },
      { orderItemId: filters.id, quantity: 2 },
    ]);
    expect(second.body.status).toBe('processing'); // reserved, not on its way yet
    await manager.post(`/api/v1/orders/${order.id}/shipments`).send({ carrier: 'usps' }).expect(400); // nothing left

    outbox.length = 0;
    // moved on from the status menu (no explicit flag): the customer gets the tracking email once
    const dispatched = await manager
      .patch(`/api/v1/orders/${order.id}/shipments/${prepared.id}`)
      .send({ status: 'in_transit' })
      .expect(200);
    expect(dispatched.body).toMatchObject({ status: 'shipped', emailed: true });
    expect(dispatched.body.shippedAt).toBeTruthy();
    expect(dispatched.body.shipments[1].customerNotifiedAt).toBeTruthy();
    expect(sent('orderShipped')).toHaveLength(1);
    expect(
      (
        await manager
          .patch(`/api/v1/orders/${order.id}/shipments/${prepared.id}`)
          .send({ trackingNumber: 'SD-9' })
          .expect(200)
      ).body.emailed
    ).toBe(false); // not again
    expect((await manager.get('/api/v1/orders/stats').expect(200)).body.inTransit).toBe(1);

    await manager.patch(`/api/v1/orders/${order.id}/shipments/${shipment.id}`).send({ status: 'delivered' }).expect(200);
    const done = await manager
      .patch(`/api/v1/orders/${order.id}/shipments/${prepared.id}`)
      .send({ status: 'delivered' })
      .expect(200);
    expect(done.body).toMatchObject({ status: 'delivered', fulfilment: { deliveredUnits: 5 } });
    expect(done.body.deliveredAt).toBeTruthy();

    // a failed delivery frees its units again; removing a shipment moves the order back
    await manager.patch(`/api/v1/orders/${order.id}/shipments/${prepared.id}`).send({ status: 'failed' }).expect(200);
    const afterFail = await manager.get(`/api/v1/orders/${order.id}`).expect(200);
    expect(afterFail.body).toMatchObject({ status: 'processing', fulfilment: { shippedUnits: 2 } });
    expect(afterFail.body.deliveredAt).toBeNull();
    const resent = await manager.post(`/api/v1/orders/${order.id}/shipments`).send({ carrier: 'own' }).expect(201);
    expect(resent.body.status).toBe('shipped');
    // the failed one can't come back now that its items went out again
    await manager.patch(`/api/v1/orders/${order.id}/shipments/${prepared.id}`).send({ status: 'in_transit' }).expect(400);
    const removed = await manager.delete(`/api/v1/orders/${order.id}/shipments/${resent.body.shipmentId}`).expect(200);
    expect(removed.body.status).toBe('processing');

    const history = await manager.get(`/api/v1/orders/${order.id}/activity`).expect(200);
    expect(history.body.results.some((r) => r.action === 'shipment.created')).toBe(true);
    expect(history.body.results.some((r) => r.action === 'order.status_changed' && r.metadata.automatic)).toBe(true);
  });

  test('a shipment added with a tracking number but still packing emails "packed" once; opting out sends nothing', async () => {
    const manager = await actingAs('sales-manager');
    const { body: order } = await newOrder(manager, { status: 'confirmed' });
    outbox.length = 0;
    const added = await manager
      .post(`/api/v1/orders/${order.id}/shipments`)
      .send({
        carrier: 'fedex',
        trackingNumber: '7730 1234',
        status: 'pending',
        items: [{ orderItemId: order.items[0].id, quantity: 1 }],
      })
      .expect(201);
    expect(added.body.emailed).toBe(true);
    expect(sent('orderShipped')[0].subject).toBe("Part of your order ORD-0001 is packed: here's your tracking");
    expect(sent('orderShipped')[0].html).toContain('https://www.fedex.com/fedextrack/?trknbr=7730%201234');
    await manager
      .patch(`/api/v1/orders/${order.id}/shipments/${added.body.shipmentId}`)
      .send({ status: 'in_transit' })
      .expect(200);
    expect(sent('orderShipped')).toHaveLength(1); // already told

    const quiet = await manager
      .post(`/api/v1/orders/${order.id}/shipments`)
      .send({ carrier: 'ups', trackingNumber: '1Z1', notifyCustomer: false })
      .expect(201);
    expect(quiet.body.emailed).toBe(false);
    expect(sent('orderShipped')).toHaveLength(1);
  });

  test('status rules, cancellation email, payments and refunds', async () => {
    const manager = await actingAs('sales-manager');
    const { body: order } = await newOrder(manager);
    expect(order.status).toBe('pending');
    await manager.post(`/api/v1/orders/${order.id}/status`).send({ status: 'delivered' }).expect(400); // not from pending

    const confirmed = await manager
      .post(`/api/v1/orders/${order.id}/status`)
      .send({ status: 'confirmed', notifyCustomer: true })
      .expect(200);
    expect(confirmed.body).toMatchObject({ status: 'confirmed', emailed: true });

    // payments: part, then the rest; a refund sticks even if the amount changes
    let paid = await manager
      .patch(`/api/v1/orders/${order.id}/payment`)
      .send({ amountPaid: 1000, paymentMethod: 'cash_on_delivery' })
      .expect(200);
    expect(paid.body).toMatchObject({ paymentStatus: 'partially_paid', paymentMethod: 'cash_on_delivery' });
    paid = await manager.patch(`/api/v1/orders/${order.id}/payment`).send({ amountPaid: order.total }).expect(200);
    expect(paid.body).toMatchObject({ paymentStatus: 'paid', balanceDue: 0 });

    // can't cancel once something is on its way
    const shipped = await manager
      .post(`/api/v1/orders/${order.id}/shipments`)
      .send({ carrier: 'usps', items: [{ orderItemId: order.items[0].id, quantity: 1 }] })
      .expect(201);
    await manager.post(`/api/v1/orders/${order.id}/status`).send({ status: 'cancelled' }).expect(400);
    await manager.delete(`/api/v1/orders/${order.id}/shipments/${shipped.body.shipmentId}`).expect(200);

    outbox.length = 0;
    const cancelled = await manager
      .post(`/api/v1/orders/${order.id}/status`)
      .send({ status: 'cancelled', reason: 'Customer changed their mind', notifyCustomer: true })
      .expect(200);
    expect(cancelled.body).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Customer changed their mind',
      emailed: true,
    });
    expect(sent('orderCancelled')[0].html).toContain('refund');
    await manager.post(`/api/v1/orders/${order.id}/shipments`).send({ carrier: 'usps' }).expect(400);

    const refunded = await manager.patch(`/api/v1/orders/${order.id}/payment`).send({ refunded: true }).expect(200);
    expect(refunded.body.paymentStatus).toBe('refunded');

    const reopened = await manager.post(`/api/v1/orders/${order.id}/status`).send({ status: 'pending' }).expect(200);
    expect(reopened.body).toMatchObject({ status: 'pending', cancelledAt: null, cancelReason: null });
  });

  test('editing items keeps shipped lines; totals and payment status follow', async () => {
    const manager = await actingAs('sales-manager');
    const { body: order } = await newOrder(manager, { status: 'confirmed', amountPaid: 100 });
    const [xp, filters] = order.items;
    await manager
      .post(`/api/v1/orders/${order.id}/shipments`)
      .send({ carrier: 'usps', items: [{ orderItemId: xp.id, quantity: 2 }] })
      .expect(201);

    const keepXp = { id: xp.id, name: xp.name, brand: 'airguard', quantity: 3, unitPrice: 150000 };
    await manager
      .patch(`/api/v1/orders/${order.id}`)
      .send({ items: [{ ...FILTER, id: filters.id }] })
      .expect(400); // XP has shipped
    await manager
      .patch(`/api/v1/orders/${order.id}`)
      .send({ items: [{ ...keepXp, quantity: 1 }] })
      .expect(400); // 2 already shipped

    const updated = await manager
      .patch(`/api/v1/orders/${order.id}`)
      .send({
        items: [keepXp, { name: 'Wall mount', quantity: 1, unitPrice: 3000 }],
        shippingFee: 0,
        discountTotal: 0,
        notes: 'Deliver after 2pm',
        shippingAddress: { city: 'Karachi' },
      })
      .expect(200);
    expect(updated.body.items.map((i) => i.name)).toEqual(['AirGuard XP', 'Wall mount']);
    expect(updated.body.items[0].id).toBe(xp.id);
    expect(updated.body).toMatchObject({
      subtotal: 453000,
      total: 453000,
      notes: 'Deliver after 2pm',
      shippingAddress: { city: 'Karachi' },
      paymentStatus: 'partially_paid',
    });

    const history = await manager.get(`/api/v1/orders/${order.id}/activity`).expect(200);
    const edit = history.body.results.find((r) => r.action === 'order.updated');
    expect(Object.keys(edit.metadata.changes)).toEqual(
      expect.arrayContaining(['items', 'total', 'notes', 'shippingAddress'])
    );
  });

  test('permissions: support can only read, marketing has no access; delete needs orders:delete', async () => {
    const manager = await actingAs('sales-manager');
    const { body: order } = await newOrder(manager);
    const support = await actingAs('support-agent');
    await support.get(`/api/v1/orders/${order.id}`).expect(200);
    await support
      .post('/api/v1/orders')
      .send({ contactId: order.contact.id, items: [XP] })
      .expect(403);
    const marketing = await actingAs('marketing');
    await marketing.get('/api/v1/orders').expect(403);
    const exec = await actingAs('sales-executive');
    await exec.patch(`/api/v1/orders/${order.id}`).send({ notes: 'ok' }).expect(200);
    await exec.delete(`/api/v1/orders/${order.id}`).expect(403);
    await manager.delete(`/api/v1/orders/${order.id}`).expect(204);
  });
});

describe('Website orders (POST /public/orders)', () => {
  const SECRET = 'orders-secret-for-tests-123';
  const body = {
    externalRef: 'KH-10045',
    customer: { firstName: 'Sara', lastName: 'Khan', email: 'Sara@Mail.test', phone: '+92 300 0000000' },
    items: [{ name: 'King Hydrogen Bottle', brand: 'king-hydrogen', sku: 'KH-B1', quantity: 2, unitPrice: 25000 }],
    shippingFee: 500,
    amountPaid: 50500,
    paymentMethod: 'online',
    status: 'confirmed',
    shippingAddress: { line1: 'House 4', city: 'Islamabad' },
  };
  const post = (payload, token = SECRET) => request(app).post(`/api/v1/public/orders?token=${token}`).send(payload);

  afterEach(() => {
    config.orders.webhookSecret = '';
  });

  test('imports once per externalRef, creates the customer, and shows in the CRM', async () => {
    await post(body).expect(404); // off until a secret is set
    config.orders.webhookSecret = SECRET;
    await post(body, 'wrong-token-wrong-token').expect(401);

    const first = await post(body).expect(201);
    expect(first.body).toMatchObject({
      reference: 'ORD-0001',
      externalRef: 'KH-10045',
      status: 'confirmed',
      total: 50500,
      created: true,
    });
    const again = await post(body).expect(200);
    expect(again.body).toMatchObject({ id: first.body.id, created: false });

    const manager = await actingAs('sales-manager');
    const order = (await manager.get(`/api/v1/orders/${first.body.id}`).expect(200)).body;
    expect(order).toMatchObject({
      source: 'website',
      paymentStatus: 'paid',
      owner: null,
      contact: { email: 'sara@mail.test' },
    });
    expect((await manager.get('/api/v1/orders?brand=king-hydrogen&source=website').expect(200)).body.totalResults).toBe(1);
    expect((await manager.get('/api/v1/orders?search=KH-10045').expect(200)).body.totalResults).toBe(1);
    const history = await manager.get(`/api/v1/orders/${order.id}/activity`).expect(200);
    expect(history.body.results[0]).toMatchObject({ action: 'order.imported' });

    await post({ ...body, externalRef: 'KH-10046', items: [] }).expect(400);
  });
});

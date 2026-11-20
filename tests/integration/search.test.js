const setupTestDB = require('../setup/setupTestDB');
const { actingAs } = require('../fixtures/user.fixture');

setupTestDB();

describe('Global search', () => {
  test('finds books, demos and tickets, filtered by permission', async () => {
    const ops = await actingAs('operations-manager');
    await ops.post('/api/v1/books').send({ title: 'Liquid Assets', author: 'Dr. James Orrington' }).expect(201);
    await ops
      .post('/api/v1/bookings')
      .send({ contact: { firstName: 'Lena', lastName: 'Liquidson', email: 'lena@test.local' }, brand: 'airguard' })
      .expect(201);
    await ops
      .post('/api/v1/support/tickets')
      .send({ contact: { firstName: 'Omar', email: 'o@test.local' }, subject: 'Liquid leaking', message: 'm' })
      .expect(201);

    const res = await ops.get('/api/v1/search?q=liquid').expect(200);
    const types = res.body.results.map((r) => r.type);
    expect(types).toEqual(expect.arrayContaining(['book', 'demo', 'ticket', 'customer']));
    expect(res.body.results.find((r) => r.type === 'book')).toMatchObject({
      title: 'Liquid Assets',
      url: expect.stringMatching(/^\/books\?book=/),
    });

    // sales executives can't read books or support
    const exec = await actingAs('sales-executive');
    const limited = await exec.get('/api/v1/search?q=liquid').expect(200);
    expect(limited.body.results.map((r) => r.type)).not.toEqual(expect.arrayContaining(['book']));
    expect(limited.body.results.some((r) => r.type === 'ticket')).toBe(false);

    await ops.get('/api/v1/search?q=a').expect(400);
  });
});

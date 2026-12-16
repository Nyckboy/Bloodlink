import request from 'supertest';
import { createLogger, createServiceApp } from '@bloodlink/common';
import { InventoryService } from './service';
import { inventoryRoutes } from './routes';
import { InMemoryInventoryRepository, RecordingPublisher } from './testing';

function setup() {
  const logger = createLogger('inventory-test');
  logger.level = 'silent';
  const repo = new InMemoryInventoryRepository();
  const publisher = new RecordingPublisher();
  const service = new InventoryService(repo, publisher, logger);
  const app = createServiceApp({ service: 'inventory-service', logger, routes: inventoryRoutes(service) });
  return { app, repo, publisher, service };
}

const agent = { 'x-user-id': 'agent-1', 'x-user-roles': 'CENTER_AGENT' };
const admin = { 'x-user-id': 'admin-1', 'x-user-roles': 'ADMIN' };
const donor = { 'x-user-id': 'donor-1', 'x-user-roles': 'DONOR' };
const center = {
  name: 'CRTS Rabat-Salé-Kénitra',
  city: 'Rabat',
  address: 'Av. Mfeddel Cherkaoui, Rabat',
  lat: 33.9716,
  lng: -6.8498,
  phone: '+212 5 37 77 10 20'
};

async function verifiedCenter(app: ReturnType<typeof setup>['app']) {
  const created = await request(app).post('/centers').set(agent).send(center);
  await request(app).patch(`/centers/${created.body.id}/status`).set(admin).send({ status: 'VERIFIED' });
  return created.body.id as string;
}

describe('centres (I-01)', () => {
  it('lets an agent register a pending centre with 8 empty stocks', async () => {
    const { app } = setup();
    const res = await request(app).post('/centers').set(agent).send(center);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: center.name, status: 'PENDING', createdBy: 'agent-1' });
    const stocks = await request(app).get('/stocks/mine').set(agent);
    expect(stocks.body.map((s: { bloodType: string }) => s.bloodType)).toEqual([
      'O-',
      'O+',
      'A-',
      'A+',
      'B-',
      'B+',
      'AB-',
      'AB+'
    ]);
    expect(stocks.body[0]).toMatchObject({ units: 0, minThreshold: 10, status: 'CRITICAL' });
  });

  it('allows only one centre per agent and validates input', async () => {
    const { app } = setup();
    await request(app).post('/centers').set(agent).send(center);
    expect((await request(app).post('/centers').set(agent).send(center)).status).toBe(409);
    const other = { 'x-user-id': 'agent-2', 'x-user-roles': 'CENTER_AGENT' };
    expect(
      (
        await request(app)
          .post('/centers')
          .set(other)
          .send({ ...center, lat: 200 })
      ).status
    ).toBe(400);
    expect((await request(app).post('/centers').set(donor).send(center)).status).toBe(403);
  });

  it('lets an admin list, verify and reject centres (reason required)', async () => {
    const { app } = setup();
    const c = await request(app).post('/centers').set(agent).send(center);
    expect((await request(app).get('/centers?status=PENDING').set(admin)).body).toHaveLength(1);
    expect((await request(app).get('/centers').set(agent)).status).toBe(403);
    const noReason = await request(app)
      .patch(`/centers/${c.body.id}/status`)
      .set(admin)
      .send({ status: 'REJECTED' });
    expect(noReason.status).toBe(400);
    const rejected = await request(app)
      .patch(`/centers/${c.body.id}/status`)
      .set(admin)
      .send({ status: 'REJECTED', reason: 'Missing authorisation' });
    expect(rejected.body).toMatchObject({ status: 'REJECTED', rejectionReason: 'Missing authorisation' });
    const ok = await request(app)
      .patch(`/centers/${c.body.id}/status`)
      .set(admin)
      .send({ status: 'VERIFIED' });
    expect(ok.body).toMatchObject({ status: 'VERIFIED', rejectionReason: null });
    expect(
      (await request(app).patch('/centers/nope/status').set(admin).send({ status: 'VERIFIED' })).status
    ).toBe(404);
  });

  it('shows public info only for verified centres', async () => {
    const { app } = setup();
    const c = await request(app).post('/centers').set(agent).send(center);
    expect((await request(app).get(`/centers/${c.body.id}`).set(donor)).status).toBe(404);
    await request(app).patch(`/centers/${c.body.id}/status`).set(admin).send({ status: 'VERIFIED' });
    const pub = await request(app).get(`/centers/${c.body.id}`).set(donor);
    expect(pub.body).toEqual({ id: c.body.id, ...center, openingHours: null });
    expect((await request(app).get('/centers/mine').set(agent)).body.id).toBe(c.body.id);
  });

  it('exposes the agent centre internally for other services', async () => {
    const { app } = setup();
    const id = await verifiedCenter(app);
    const res = await request(app).get('/internal/members/agent-1/center');
    expect(res.body).toMatchObject({ id, status: 'VERIFIED', lat: center.lat });
    expect((await request(app).get('/internal/members/unknown/center')).status).toBe(404);
  });

  it('lists verified centres only in the directory, and serves one internally', async () => {
    const { app } = setup();
    const id = await verifiedCenter(app);
    await request(app)
      .post('/centers')
      .set({ 'x-user-id': 'agent-2', 'x-user-roles': 'CENTER_AGENT' })
      .send({ ...center, name: 'Pending' });
    const list = await request(app)
      .get('/centers/directory')
      .set({ 'x-user-id': 'd', 'x-user-roles': 'DONOR' });
    expect(list.body.map((c: { id: string }) => c.id)).toEqual([id]);
    expect(list.body[0]).not.toHaveProperty('createdBy');
    expect((await request(app).get(`/internal/centers/${id}`)).body).toMatchObject({ id, name: center.name });
  });

  it('lists the agents of a centre for notifications', async () => {
    const { app } = setup();
    const id = await verifiedCenter(app);
    expect((await request(app).get(`/internal/centers/${id}/members`)).body).toEqual({
      centerId: id,
      agentIds: ['agent-1']
    });
  });
});

describe('stock (I-02, I-03, I-04)', () => {
  it('refuses stock changes until the centre is verified', async () => {
    const { app } = setup();
    await request(app).post('/centers').set(agent).send(center);
    const res = await request(app)
      .post('/stocks/mine/movements')
      .set(agent)
      .send({ bloodType: 'A+', delta: 5 });
    expect(res.status).toBe(403);
  });

  it('adds and removes bags, refusing to go below zero', async () => {
    const { app } = setup();
    await verifiedCenter(app);
    const inRes = await request(app)
      .post('/stocks/mine/movements')
      .set(agent)
      .send({ bloodType: 'A+', delta: 20 });
    expect(inRes.body).toMatchObject({ bloodType: 'A+', units: 20, status: 'HEALTHY', lowAlert: false });
    const tooMuch = await request(app)
      .post('/stocks/mine/movements')
      .set(agent)
      .send({ bloodType: 'A+', delta: -21 });
    expect(tooMuch.status).toBe(400);
    expect(
      (await request(app).post('/stocks/mine/movements').set(agent).send({ bloodType: 'A+', delta: 0 }))
        .status
    ).toBe(400);
  });

  it('publishes stock.low once when the threshold is crossed (scenario B)', async () => {
    const { app, publisher } = setup();
    const centerId = await verifiedCenter(app);
    await request(app).post('/stocks/mine/movements').set(agent).send({ bloodType: 'A+', delta: 12 });
    expect(publisher.events).toHaveLength(0);
    const out = await request(app)
      .post('/stocks/mine/movements')
      .set(agent)
      .send({ bloodType: 'A+', delta: -3 });
    expect(out.body).toMatchObject({ units: 9, status: 'LOW', lowAlert: true });
    expect(publisher.events).toHaveLength(1);
    expect(publisher.events[0]).toMatchObject({
      type: 'stock.low',
      payload: { centerId, bloodType: 'A+', units: 9, minThreshold: 10 }
    });
    await request(app).post('/stocks/mine/movements').set(agent).send({ bloodType: 'A+', delta: -1 });
    expect(publisher.events).toHaveLength(1); // already below: no repeat alert
  });

  it('treats raising the threshold above the level as a crossing', async () => {
    const { app, publisher } = setup();
    await verifiedCenter(app);
    await request(app).post('/stocks/mine/movements').set(agent).send({ bloodType: 'O-', delta: 15 });
    const res = await request(app).patch('/stocks/mine/O-/threshold').set(agent).send({ minThreshold: 20 });
    expect(res.body).toMatchObject({ units: 15, minThreshold: 20, status: 'LOW', lowAlert: true });
    expect(publisher.events.map((e) => e.type)).toEqual(['stock.low']);
    expect(
      (await request(app).patch('/stocks/mine/Z+/threshold').set(agent).send({ minThreshold: 5 })).status
    ).toBe(400);
  });

  it('keeps working when the broker is down', async () => {
    const { app, publisher } = setup();
    await verifiedCenter(app);
    publisher.fail = true;
    await request(app).post('/stocks/mine/movements').set(agent).send({ bloodType: 'B-', delta: 11 });
    const res = await request(app)
      .post('/stocks/mine/movements')
      .set(agent)
      .send({ bloodType: 'B-', delta: -2 });
    expect(res.status).toBe(200);
    expect(res.body.lowAlert).toBe(true);
  });

  it('aggregates a national overview for admins, verified centres only', async () => {
    const { app } = setup();
    await verifiedCenter(app);
    await request(app).post('/stocks/mine/movements').set(agent).send({ bloodType: 'O+', delta: 40 });
    const pendingAgent = { 'x-user-id': 'agent-2', 'x-user-roles': 'CENTER_AGENT' };
    await request(app)
      .post('/centers')
      .set(pendingAgent)
      .send({ ...center, name: 'Pending centre' });
    const res = await request(app).get('/stocks/overview').set(admin);
    expect(res.body.centers).toHaveLength(1);
    const oPlus = res.body.national.find((n: { bloodType: string }) => n.bloodType === 'O+');
    expect(oPlus).toMatchObject({ units: 40, minThreshold: 10, status: 'HEALTHY', centersBelowThreshold: 0 });
    const oMinus = res.body.national.find((n: { bloodType: string }) => n.bloodType === 'O-');
    expect(oMinus.centersBelowThreshold).toBe(1);
    expect((await request(app).get('/stocks/overview').set(agent)).status).toBe(403);
  });
});

describe('donation.confirmed consumer', () => {
  it('adds one bag to the centre stock and logs a DONATION movement', async () => {
    const { app, service, repo } = setup();
    const centerId = await verifiedCenter(app);
    await service.onDonationConfirmed(centerId, 'O-');
    expect((await request(app).get('/stocks/mine').set(agent)).body[0]).toMatchObject({
      bloodType: 'O-',
      units: 1
    });
    expect(repo.movements.at(-1)).toMatchObject({ reason: 'DONATION', delta: 1 });
    await expect(service.onDonationConfirmed('unknown', 'O-')).rejects.toThrow(/Unknown centre/);
  });
});

describe('shortage forecast', () => {
  it('shows days left per type from the movement history (dev seed)', async () => {
    const { app } = setup();
    const id = await verifiedCenter(app);
    expect((await request(app).post(`/internal/dev/centers/${id}/history`)).body.movements).toBeGreaterThan(
      300
    );
    // 5 O- bags left: O- is used ~1.8 bags/day more than collected in the seed history
    await request(app).post('/stocks/mine/movements').set(agent).send({ bloodType: 'O-', delta: 5 });
    const forecast = (await request(app).get('/stocks/mine/forecast').set(agent)).body;
    expect(forecast).toHaveLength(8);
    const oNeg = forecast.find((f: { bloodType: string }) => f.bloodType === 'O-');
    expect(oNeg.status).toBe('SHORTAGE_SOON');
    expect(oNeg.daysLeft).toBeLessThan(7);
    expect(forecast.find((f: { bloodType: string }) => f.bloodType === 'AB+').status).toBe('STABLE');
  });

  it('announces a coming shortage once a week per centre and type', async () => {
    const { app, service, publisher } = setup();
    const id = await verifiedCenter(app);
    await request(app).post(`/internal/dev/centers/${id}/history`);
    await request(app).post('/stocks/mine/movements').set(agent).send({ bloodType: 'O-', delta: 5 });
    const first = await service.runShortageForecast();
    expect(first).toBeGreaterThanOrEqual(1);
    expect(await service.runShortageForecast()).toBe(0);
    const evt = publisher.events.find(
      (e) => e.type === 'stock.shortage.forecast' && (e.payload as { bloodType: string }).bloodType === 'O-'
    )!;
    expect(evt.payload).toMatchObject({ centerId: id, centerName: center.name, units: 5, lat: center.lat });
  });

  it('is reserved to the agents of verified centres', async () => {
    const { app } = setup();
    await request(app).post('/centers').set(agent).send(center);
    expect((await request(app).get('/stocks/mine/forecast').set(agent)).status).toBe(403);
    expect((await request(app).get('/stocks/mine/forecast').set(admin)).status).toBe(403);
  });
});

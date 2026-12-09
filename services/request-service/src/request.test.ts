import request from 'supertest';
import { createLogger, createServiceApp } from '@bloodlink/common';
import { RequestService } from './service';
import { requestRoutes } from './routes';
import { FakeCenterDirectory, FakeMatching, InMemoryRequestRepository, RecordingPublisher } from './testing';

const NOW = new Date('2026-12-10T09:00:00Z');
const agent = { 'x-user-id': 'agent-1', 'x-user-roles': 'CENTER_AGENT' };
const otherAgent = { 'x-user-id': 'agent-2', 'x-user-roles': 'CENTER_AGENT' };
const donorA = { 'x-user-id': 'donor-a', 'x-user-roles': 'DONOR' };
const donorB = { 'x-user-id': 'donor-b', 'x-user-roles': 'DONOR' };
const stranger = { 'x-user-id': 'donor-x', 'x-user-roles': 'DONOR' };

function setup() {
  const logger = createLogger('request-test');
  logger.level = 'silent';
  const repo = new InMemoryRequestRepository();
  const centers = new FakeCenterDirectory();
  const matching = new FakeMatching();
  const publisher = new RecordingPublisher();
  let now = NOW;
  const service = new RequestService(repo, centers, matching, publisher, logger, () => now);
  const app = createServiceApp({ service: 'request-service', logger, routes: requestRoutes(service) });
  const base = {
    name: 'CRTS Rabat',
    city: 'Rabat',
    address: 'Av. Mfeddel Cherkaoui',
    lat: 33.97,
    lng: -6.85
  };
  centers.centers.set('agent-1', { ...base, id: 'center-1', status: 'VERIFIED' });
  centers.centers.set('agent-2', { ...base, id: 'center-2', name: 'CRTS Casablanca', status: 'VERIFIED' });
  matching.donors = [
    { donorId: 'donor-a', bloodType: 'O-', distanceKm: 2.4 },
    { donorId: 'donor-b', bloodType: 'O-', distanceKm: 6.1 }
  ];
  const setNow = (d: Date) => (now = d);
  return { app, repo, centers, matching, publisher, service, setNow };
}

const body = (over: Record<string, unknown> = {}) => ({
  requiredTypes: ['O-'],
  unitsNeeded: 2,
  urgency: 'CRITICAL',
  deadline: '2026-12-10T18:00:00Z',
  ...over
});

describe('creating requests (R-01)', () => {
  it('creates a request, alerts matched donors and publishes donors.matched', async () => {
    const { app, publisher, matching } = setup();
    const res = await request(app)
      .post('/requests')
      .set(agent)
      .send(body({ notes: 'Trauma' }));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'OPEN',
      centerId: 'center-1',
      centerName: 'CRTS Rabat',
      requiredTypes: ['O-'],
      notifiedCount: 2,
      matchingAvailable: true
    });
    expect(matching.queries[0]).toMatchObject({ requiredTypes: ['O-'], lat: 33.97, lng: -6.85 });
    expect(publisher.events.map((e) => e.type)).toEqual(['donors.matched']);
    expect(publisher.events[0].payload).toMatchObject({ wave: 1, donors: matching.donors });
  });

  it('still creates the request when matching is unavailable', async () => {
    const { app, matching, publisher } = setup();
    matching.available = false;
    const res = await request(app).post('/requests').set(agent).send(body());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ notifiedCount: 0, matchingAvailable: false });
    expect(publisher.events).toHaveLength(0);
  });

  it('refuses unverified or unregistered centres, past deadlines and bad input', async () => {
    const { app, centers } = setup();
    centers.centers.set('agent-1', { ...centers.centers.get('agent-1')!, status: 'PENDING' });
    expect((await request(app).post('/requests').set(agent).send(body())).status).toBe(403);
    const nobody = { 'x-user-id': 'agent-9', 'x-user-roles': 'CENTER_AGENT' };
    expect((await request(app).post('/requests').set(nobody).send(body())).status).toBe(403);
    expect(
      (
        await request(app)
          .post('/requests')
          .set(otherAgent)
          .send(body({ deadline: '2026-12-09T00:00:00Z' }))
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/requests')
          .set(otherAgent)
          .send(body({ requiredTypes: [] }))
      ).status
    ).toBe(400);
    expect((await request(app).post('/requests').set(donorA).send(body())).status).toBe(403);
  });

  it('removes duplicate blood types', async () => {
    const { app } = setup();
    const res = await request(app)
      .post('/requests')
      .set(agent)
      .send(body({ requiredTypes: ['A-', 'A-', 'O-'] }));
    expect(res.body.requiredTypes).toEqual(['A-', 'O-']);
  });
});

describe('scenario A: donor responses, confirmation and auto-close (R-02, R-03)', () => {
  it('runs end to end', async () => {
    const { app, publisher } = setup();
    const created = (await request(app).post('/requests').set(agent).send(body())).body;

    // donors see the alert with distance
    const alerts = await request(app).get('/requests/alerts').set(donorA);
    expect(alerts.body).toHaveLength(1);
    expect(alerts.body[0]).toMatchObject({ distanceKm: 2.4, myResponse: null, request: { id: created.id } });

    // a stranger cannot answer
    expect(
      (
        await request(app)
          .post(`/requests/${created.id}/responses`)
          .set(stranger)
          .send({ status: 'ACCEPTED' })
      ).status
    ).toBe(403);

    const accA = await request(app)
      .post(`/requests/${created.id}/responses`)
      .set(donorA)
      .send({ status: 'ACCEPTED' });
    expect(accA.body.center).toMatchObject({ name: 'CRTS Rabat' });
    const decB = await request(app)
      .post(`/requests/${created.id}/responses`)
      .set(donorB)
      .send({ status: 'DECLINED' });
    expect(decB.body.center).toBeNull();
    // donor B changes their mind
    await request(app).post(`/requests/${created.id}/responses`).set(donorB).send({ status: 'ACCEPTED' });

    // the centre sees responses with distance only
    const detail = await request(app).get(`/requests/${created.id}`).set(agent);
    expect(detail.body.counts).toMatchObject({ accepted: 2, declined: 0 });
    const [rA, rB] = detail.body.responses;
    expect(Object.keys(rA)).not.toContain('location');
    expect(rA).toMatchObject({ donorId: 'donor-a', distanceKm: 2.4, status: 'ACCEPTED' });

    // another centre cannot see it
    expect((await request(app).get(`/requests/${created.id}`).set(otherAgent)).status).toBe(404);

    await request(app).post(`/requests/${created.id}/responses/${rA.id}/arrived`).set(agent);
    const c1 = await request(app).post(`/requests/${created.id}/responses/${rA.id}/confirm`).set(agent);
    expect(c1.body).toMatchObject({ response: { status: 'DONATED' }, requestStatus: 'OPEN' });
    const c2 = await request(app).post(`/requests/${created.id}/responses/${rB.id}/confirm`).set(agent);
    expect(c2.body.requestStatus).toBe('FULFILLED');

    // confirming twice is refused
    expect(
      (await request(app).post(`/requests/${created.id}/responses/${rB.id}/confirm`).set(agent)).status
    ).toBe(409);

    const types = publisher.events.map((e) => e.type);
    expect(types.filter((t) => t === 'donation.confirmed')).toHaveLength(2);
    expect(types.at(-1)).toBe('request.closed');
    const donation = publisher.events.find((e) => e.type === 'donation.confirmed')!;
    expect(donation.payload).toMatchObject({
      donorId: 'donor-a',
      centerId: 'center-1',
      requestId: created.id,
      bloodType: 'O-',
      volumeMl: 450,
      date: '2026-12-10'
    });

    // closed requests disappear from alerts and refuse new answers
    expect((await request(app).get('/requests/alerts').set(donorA)).body).toHaveLength(0);
    expect(
      (await request(app).post(`/requests/${created.id}/responses`).set(donorA).send({ status: 'DECLINED' }))
        .status
    ).toBe(409);
  });

  it('handles not eligible on site and refuses invalid transitions', async () => {
    const { app } = setup();
    const created = (await request(app).post('/requests').set(agent).send(body())).body;
    await request(app).post(`/requests/${created.id}/responses`).set(donorA).send({ status: 'DECLINED' });
    const [r] = (await request(app).get(`/requests/${created.id}`).set(agent)).body.responses;
    expect(
      (await request(app).post(`/requests/${created.id}/responses/${r.id}/arrived`).set(agent)).status
    ).toBe(409);
    expect(
      (await request(app).post(`/requests/${created.id}/responses/${r.id}/confirm`).set(agent)).status
    ).toBe(409);
    await request(app).post(`/requests/${created.id}/responses`).set(donorA).send({ status: 'ACCEPTED' });
    const ne = await request(app).post(`/requests/${created.id}/responses/${r.id}/not-eligible`).set(agent);
    expect(ne.body.status).toBe('NOT_ELIGIBLE');
    // donor can no longer change it
    expect(
      (await request(app).post(`/requests/${created.id}/responses`).set(donorA).send({ status: 'ACCEPTED' }))
        .status
    ).toBe(409);
    expect(
      (await request(app).post(`/requests/${created.id}/responses/nope/confirm`).set(agent)).status
    ).toBe(404);
  });

  it('lets the agent cancel, once', async () => {
    const { app, publisher } = setup();
    const created = (await request(app).post('/requests').set(agent).send(body())).body;
    expect((await request(app).post(`/requests/${created.id}/cancel`).set(agent)).body.status).toBe(
      'CANCELLED'
    );
    expect((await request(app).post(`/requests/${created.id}/cancel`).set(agent)).status).toBe(409);
    expect(publisher.events.at(-1)).toMatchObject({
      type: 'request.closed',
      payload: { reason: 'CANCELLED' }
    });
    const list = await request(app).get('/requests').set(agent);
    expect(list.body[0]).toMatchObject({ status: 'CANCELLED', counts: { accepted: 0 } });
  });

  it('expires overdue requests (R-03)', async () => {
    const { app, service, setNow, publisher } = setup();
    await request(app)
      .post('/requests')
      .set(agent)
      .send(body({ deadline: '2026-12-10T10:00:00Z' }));
    await request(app)
      .post('/requests')
      .set(agent)
      .send(body({ deadline: '2026-12-11T10:00:00Z' }));
    setNow(new Date('2026-12-10T12:00:00Z'));
    expect(await service.expireOverdue()).toBe(1);
    expect(await service.expireOverdue()).toBe(0);
    expect(publisher.events.at(-1)).toMatchObject({ type: 'request.closed', payload: { reason: 'EXPIRED' } });
  });
});

describe('scenario B: stock.low suggestions', () => {
  it('turns stock.low into one pre-filled suggestion per type, usable once', async () => {
    const { app, service } = setup();
    await service.onStockLow({ centerId: 'center-1', bloodType: 'A+', units: 8, minThreshold: 10 });
    await service.onStockLow({ centerId: 'center-1', bloodType: 'A+', units: 6, minThreshold: 10 });
    await service.onStockLow({ centerId: 'center-2', bloodType: 'B-', units: 0, minThreshold: 10 });
    const list = await request(app).get('/requests/suggestions').set(agent);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({
      bloodType: 'A+',
      units: 6,
      prefill: { requiredTypes: ['A+'], unitsNeeded: 5, urgency: 'HIGH' }
    });
    const other = await request(app).get('/requests/suggestions').set(otherAgent);
    expect(other.body[0].prefill.urgency).toBe('CRITICAL');

    await request(app)
      .post('/requests')
      .set(agent)
      .send(body({ requiredTypes: ['A+'], suggestionId: list.body[0].id }));
    expect((await request(app).get('/requests/suggestions').set(agent)).body).toHaveLength(0);

    const s2 = (await request(app).get('/requests/suggestions').set(otherAgent)).body[0];
    expect((await request(app).post(`/requests/suggestions/${s2.id}/dismiss`).set(agent)).status).toBe(404);
    expect((await request(app).post(`/requests/suggestions/${s2.id}/dismiss`).set(otherAgent)).status).toBe(
      204
    );
  });
});

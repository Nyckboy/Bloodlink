import request from 'supertest';
import { createLogger, createServiceApp } from '@bloodlink/common';
import { DonorService } from './service';
import { donorRoutes } from './routes';
import { InMemoryDonorRepository, RecordingPublisher } from './testing';

function setup() {
  const logger = createLogger('donor-test');
  logger.level = 'silent';
  const repo = new InMemoryDonorRepository();
  const publisher = new RecordingPublisher();
  const service = new DonorService(repo, publisher, logger);
  const app = createServiceApp({ service: 'donor-service', logger, routes: donorRoutes(service) });
  return { app, repo, publisher, service };
}

const donorHeaders = { 'x-user-id': 'kc-1', 'x-user-roles': 'DONOR' };
const profile = {
  firstName: 'Youssef',
  lastName: 'El Amrani',
  phone: '+212 6 61 23 45 67',
  bloodType: 'O-',
  birthDate: '1996-04-12',
  sex: 'M',
  weightKg: 72,
  city: 'Rabat',
  location: { lat: 33.9716, lng: -6.8498 },
  consent: true
};

describe('donor-service /donors/me', () => {
  it('requires the DONOR role', async () => {
    const { app } = setup();
    expect((await request(app).get('/donors/me')).status).toBe(401);
    expect(
      (await request(app).get('/donors/me').set({ 'x-user-id': 'a', 'x-user-roles': 'CENTER_AGENT' })).status
    ).toBe(403);
  });

  it('returns 404 before the profile exists', async () => {
    const { app } = setup();
    expect((await request(app).get('/donors/me').set(donorHeaders)).status).toBe(404);
  });

  it('creates a profile, computes eligibility and publishes donor.updated (D-01)', async () => {
    const { app, publisher } = setup();
    const res = await request(app).post('/donors/me').set(donorHeaders).send(profile);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      keycloakId: 'kc-1',
      bloodType: 'O-',
      alertRadiusKm: 10,
      available: true
    });
    expect(res.body.eligibility.eligible).toBe(true);
    expect(publisher.events).toHaveLength(1);
    expect(publisher.events[0]).toMatchObject({
      type: 'donor.updated',
      source: 'donor-service',
      payload: { donorId: res.body.id, bloodType: 'O-', location: { lat: 33.9716, lng: -6.8498 } }
    });
    expect(publisher.events[0].correlationId).toBe(res.headers['x-correlation-id']);
  });

  it('refuses a profile without explicit consent or with invalid data', async () => {
    const { app } = setup();
    const noConsent = await request(app)
      .post('/donors/me')
      .set(donorHeaders)
      .send({ ...profile, consent: false });
    expect(noConsent.status).toBe(400);
    const badType = await request(app)
      .post('/donors/me')
      .set(donorHeaders)
      .send({ ...profile, bloodType: 'C+' });
    expect(badType.status).toBe(400);
    const extra = await request(app)
      .post('/donors/me')
      .set(donorHeaders)
      .send({ ...profile, role: 'ADMIN' });
    expect(extra.status).toBe(400);
  });

  it('refuses a second profile for the same account', async () => {
    const { app } = setup();
    await request(app).post('/donors/me').set(donorHeaders).send(profile);
    expect((await request(app).post('/donors/me').set(donorHeaders).send(profile)).status).toBe(409);
  });

  it('updates profile, availability and radius (D-02)', async () => {
    const { app, publisher } = setup();
    await request(app).post('/donors/me').set(donorHeaders).send(profile);
    const upd = await request(app).patch('/donors/me').set(donorHeaders).send({ city: 'Salé' });
    expect(upd.body.city).toBe('Salé');
    const av = await request(app)
      .patch('/donors/me/availability')
      .set(donorHeaders)
      .send({ available: false, alertRadiusKm: 20 });
    expect(av.body).toEqual({ available: false, alertRadiusKm: 20 });
    expect(publisher.events).toHaveLength(3);
    const badRadius = await request(app)
      .patch('/donors/me/availability')
      .set(donorHeaders)
      .send({ alertRadiusKm: 7 });
    expect(badRadius.status).toBe(400);
    expect((await request(app).patch('/donors/me/availability').set(donorHeaders).send({})).status).toBe(400);
  });

  it('still saves the profile when the broker is down', async () => {
    const { app, publisher } = setup();
    publisher.fail = true;
    expect((await request(app).post('/donors/me').set(donorHeaders).send(profile)).status).toBe(201);
  });
});

describe('donation.confirmed consumer (D-03)', () => {
  it('records history, updates eligibility and ignores duplicates', async () => {
    const { app, service } = setup();
    const created = await request(app).post('/donors/me').set(donorHeaders).send(profile);
    const donation = {
      id: '7d0e3c3e-1f1a-4a4b-9a0e-1b2c3d4e5f60',
      donorId: created.body.id,
      centerId: 'center-1',
      requestId: null,
      date: new Date().toISOString().slice(0, 10),
      volumeMl: 450,
      bloodType: 'O-' as const,
      status: 'CONFIRMED'
    };
    await service.onDonationConfirmed(donation);
    await service.onDonationConfirmed(donation);

    const history = await request(app).get('/donors/me/donations').set(donorHeaders);
    expect(history.body).toHaveLength(1);
    const me = await request(app).get('/donors/me').set(donorHeaders);
    expect(me.body.lastDonationDate).toBe(donation.date);
    expect(me.body.eligibility.eligible).toBe(false);
    expect(me.body.eligibility.reasons).toEqual(['RECOVERY_PERIOD']);
  });

  it('applies the yearly limit and sends recent donation dates to matching (M-01)', async () => {
    const { app, service, publisher } = setup();
    const created = await request(app).post('/donors/me').set(donorHeaders).send(profile);
    const today = new Date();
    const daysAgo = (n: number) => new Date(today.getTime() - n * 86_400_000).toISOString().slice(0, 10);
    // 5 donations in the last 12 months, the latest 70 days ago (past the 60-day delay for men)
    for (const [i, n] of [70, 135, 200, 265, 330, 400].entries()) {
      await service.onDonationConfirmed({
        id: `00000000-0000-4000-8000-00000000000${i}`,
        donorId: created.body.id,
        centerId: 'center-1',
        requestId: null,
        date: daysAgo(n),
        volumeMl: 450,
        bloodType: 'O-',
        status: 'CONFIRMED'
      });
    }
    const me = await request(app).get('/donors/me').set(donorHeaders);
    expect(me.body.eligibility.reasons).toEqual(['YEARLY_LIMIT']);
    expect(me.body.eligibility.maxDonationsPerYear).toBe(5);
    const last = publisher.events.filter((e) => e.type === 'donor.updated').at(-1)!;
    expect((last.payload as { recentDonationDates: string[] }).recentDonationDates).toHaveLength(5);
  });

  it('fails for unknown donors so the message goes to the DLQ', async () => {
    const { service } = setup();
    await expect(
      service.onDonationConfirmed({
        id: 'x',
        donorId: 'nope',
        centerId: 'c',
        requestId: null,
        date: '2026-12-01',
        volumeMl: 450,
        bloodType: 'A+',
        status: 'CONFIRMED'
      })
    ).rejects.toThrow(/Unknown donor/);
  });
});

describe('GET /internal/donors (matching resync)', () => {
  it('pages through donors without names, phones or addresses', async () => {
    const { app } = setup();
    for (const id of ['kc-a', 'kc-b', 'kc-c']) {
      await request(app).post('/donors/me').set({ 'x-user-id': id, 'x-user-roles': 'DONOR' }).send(profile);
    }
    const first = await request(app).get('/internal/donors?limit=2');
    expect(first.status).toBe(200);
    expect(first.body.items).toHaveLength(2);
    expect(first.body.items[0]).not.toHaveProperty('firstName');
    expect(first.body.items[0]).not.toHaveProperty('phone');
    expect(first.body.items[0]).toMatchObject({ bloodType: 'O-', recentDonationDates: [] });
    const second = await request(app).get(`/internal/donors?limit=2&after=${first.body.next}`);
    expect(second.body.items).toHaveLength(1);
    expect(second.body.next).toBeNull();
  });
});

describe('GET /internal/donors/:id/contact (notifications)', () => {
  it('returns the first name and the login email forwarded by the gateway', async () => {
    const { app } = setup();
    const created = await request(app)
      .post('/donors/me')
      .set({ ...donorHeaders, 'x-user-email': 'youssef@example.ma' })
      .send(profile);
    const res = await request(app).get(`/internal/donors/${created.body.id}/contact`);
    expect(res.body).toEqual({ donorId: created.body.id, firstName: 'Youssef', email: 'youssef@example.ma' });
    expect((await request(app).get('/internal/donors/nope/contact')).status).toBe(404);
  });
});

describe('GET /internal/donors/:id/card (community requests)', () => {
  it('returns blood type, eligibility, first name and phone', async () => {
    const { app } = setup();
    const created = await request(app).post('/donors/me').set(donorHeaders).send(profile);
    const res = await request(app).get(`/internal/donors/${created.body.id}/card`);
    expect(res.body).toEqual({
      donorId: created.body.id,
      firstName: 'Youssef',
      phone: profile.phone,
      bloodType: 'O-',
      eligible: true,
      reasons: []
    });
    expect((await request(app).get('/internal/donors/nope/card')).status).toBe(404);
  });
});

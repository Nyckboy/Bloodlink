import request from 'supertest';
import { createLogger, createServiceApp } from '@bloodlink/common';
import { MatchingService } from './service';
import { matchingRoutes } from './routes';
import { InMemoryProjectionRepository } from './testing';
import type { DonorSnapshot } from './model';

const today = new Date('2026-12-16T10:00:00Z');
// CRTS Casablanca-Settat
const casa = { lat: 33.5883, lng: -7.6114 };

function setup() {
  const logger = createLogger('matching-test');
  logger.level = 'silent';
  const repo = new InMemoryProjectionRepository();
  const service = new MatchingService(repo, undefined, () => today);
  const app = createServiceApp({ service: 'matching-service', logger, routes: matchingRoutes(service) });
  return { app, repo, service };
}

let n = 0;
function donor(overrides: Partial<DonorSnapshot> = {}): DonorSnapshot {
  n++;
  return {
    donorId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    bloodType: 'O-',
    // ~1 km from the centre
    location: { lat: 33.5973, lng: -7.6114 },
    alertRadiusKm: 10,
    available: true,
    birthDate: '1996-04-12',
    sex: 'M',
    weightKg: 72,
    lastDonationDate: null,
    recentDonationDates: [],
    ...overrides
  };
}

const at = '2026-12-16T09:00:00.000Z';

describe('POST /internal/match', () => {
  it('returns compatible, available, eligible donors inside their radius, nearest first', async () => {
    const { app, service } = setup();
    const near = donor({ bloodType: 'O+' });
    const nearer = donor({ bloodType: 'A+', location: { lat: 33.5893, lng: -7.6114 } });
    await service.onDonorUpdated(near, at);
    await service.onDonorUpdated(nearer, at);
    await service.onDonorUpdated(donor({ bloodType: 'B+' }), at); // incompatible with A+
    await service.onDonorUpdated(donor({ available: false }), at);
    await service.onDonorUpdated(donor({ location: null }), at);
    // 82 km away (Rabat), even with the largest radius
    await service.onDonorUpdated(donor({ location: { lat: 33.9716, lng: -6.8498 }, alertRadiusKm: 20 }), at);

    const res = await request(app)
      .post('/internal/match')
      .send({ requestId: 'r1', requiredTypes: ['A+'], ...casa });
    expect(res.status).toBe(200);
    expect(res.body.donors).toEqual([
      { donorId: nearer.donorId, bloodType: 'A+', distanceKm: 0.1 },
      { donorId: near.donorId, bloodType: 'O+', distanceKm: 1 }
    ]);
  });

  it("uses each donor's own alert radius", async () => {
    const { app, service } = setup();
    // ~7 km away
    const place = { lat: 33.6513, lng: -7.6114 };
    const small = donor({ location: place, alertRadiusKm: 5 });
    const large = donor({ location: place, alertRadiusKm: 10 });
    await service.onDonorUpdated(small, at);
    await service.onDonorUpdated(large, at);
    const res = await request(app)
      .post('/internal/match')
      .send({ requiredTypes: ['O-'], ...casa });
    expect(res.body.donors.map((d: { donorId: string }) => d.donorId)).toEqual([large.donorId]);
  });

  it('applies the Moroccan rules: 60/90-day delay and 5/3 donations a year', async () => {
    const { app, service } = setup();
    const ok = donor({ lastDonationDate: '2026-10-01' }); // 76 days, man
    await service.onDonorUpdated(ok, at);
    await service.onDonorUpdated(donor({ sex: 'F', lastDonationDate: '2026-10-01' }), at); // < 90 days
    await service.onDonorUpdated(
      donor({
        lastDonationDate: '2026-10-01',
        recentDonationDates: ['2026-10-01', '2026-08-01', '2026-06-01', '2026-04-01', '2026-02-01']
      }),
      at
    );
    await service.onDonorUpdated(donor({ birthDate: '2010-01-01' }), at); // minor
    await service.onDonorUpdated(donor({ weightKg: 45 }), at);

    const res = await request(app)
      .post('/internal/match')
      .send({ requiredTypes: ['O-'], ...casa });
    expect(res.body.donors.map((d: { donorId: string }) => d.donorId)).toEqual([ok.donorId]);
  });

  it('only counts donations of the last 12 months for the yearly limit', async () => {
    const { app, service } = setup();
    const d = donor({
      lastDonationDate: '2026-10-01',
      recentDonationDates: ['2026-10-01', '2026-08-01', '2026-06-01', '2026-04-01', '2025-11-01']
    });
    await service.onDonorUpdated(d, at);
    const res = await request(app)
      .post('/internal/match')
      .send({ requiredTypes: ['O-'], ...casa });
    expect(res.body.donors).toHaveLength(1);
  });

  it('supports exact types (shortage invitations), exclusions and a limit', async () => {
    const { app, service } = setup();
    const oNeg = donor({ bloodType: 'O-' });
    const oPos = donor({ bloodType: 'O+' });
    const other = donor({ bloodType: 'O+' });
    for (const d of [oNeg, oPos, other]) await service.onDonorUpdated(d, at);

    const exact = await request(app)
      .post('/internal/match')
      .send({ requiredTypes: ['O+'], exact: true, ...casa });
    expect(exact.body.donors.map((d: { bloodType: string }) => d.bloodType)).toEqual(['O+', 'O+']);

    const excluded = await request(app)
      .post('/internal/match')
      .send({ requiredTypes: ['O+'], excludeDonorIds: [oPos.donorId], limit: 1, ...casa });
    expect(excluded.body.donors).toHaveLength(1);
    expect(excluded.body.donors[0].donorId).not.toBe(oPos.donorId);
  });

  it('never returns positions or personal data', async () => {
    const { app, service } = setup();
    await service.onDonorUpdated(donor(), at);
    const res = await request(app)
      .post('/internal/match')
      .send({ requiredTypes: ['O-'], ...casa });
    expect(Object.keys(res.body.donors[0]).sort()).toEqual(['bloodType', 'distanceKm', 'donorId']);
  });

  it('rejects invalid queries', async () => {
    const { app } = setup();
    expect(
      (
        await request(app)
          .post('/internal/match')
          .send({ requiredTypes: [], ...casa })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/internal/match')
          .send({ requiredTypes: ['X+'], ...casa })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/internal/match')
          .send({ requiredTypes: ['O-'], lat: 200, lng: 0 })
      ).status
    ).toBe(400);
  });
});

describe('donor.updated consumer', () => {
  it('ignores an event older than the stored one (out-of-order delivery)', async () => {
    const { app, service } = setup();
    const d = donor();
    expect(await service.onDonorUpdated({ ...d, available: false }, '2026-12-16T09:05:00Z')).toBe(true);
    expect(await service.onDonorUpdated({ ...d, available: true }, '2026-12-16T09:00:00Z')).toBe(false);
    const res = await request(app)
      .post('/internal/match')
      .send({ requiredTypes: ['O-'], ...casa });
    expect(res.body.donors).toHaveLength(0);
  });

  it('reports stats', async () => {
    const { app, service } = setup();
    await service.onDonorUpdated(donor({ bloodType: 'A+' }), at);
    await service.onDonorUpdated(donor({ bloodType: 'A+', available: false }), at);
    const res = await request(app).get('/internal/stats');
    expect(res.body).toEqual({ donors: 2, availableByType: { 'A+': 1 } });
  });
});

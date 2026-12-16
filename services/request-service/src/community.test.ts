import request from 'supertest';
import { Router } from 'express';
import { createLogger, createServiceApp } from '@bloodlink/common';
import { CommunityService } from './communityService';
import { communityRoutes } from './communityRoutes';
import { InMemoryCommunityRepository } from './communityTesting';
import { mentionsMoney } from './communitySchemas';
import { FakeCenterDirectory, FakeDonorDirectory, FakeMatching, RecordingPublisher } from './testing';

const NOW = new Date('2026-12-16T09:00:00Z');
const family = { 'x-user-id': 'family-1', 'x-user-roles': 'DONOR', 'x-user-name': 'Khadija%20Alami' };
const donorA = { 'x-user-id': 'donor-a', 'x-user-roles': 'DONOR' };
const donorB = { 'x-user-id': 'donor-b', 'x-user-roles': 'DONOR' };
const agent = { 'x-user-id': 'agent-1', 'x-user-roles': 'CENTER_AGENT', 'x-user-name': 'Karim%20Alaoui' };
const otherAgent = { 'x-user-id': 'agent-2', 'x-user-roles': 'CENTER_AGENT' };
const admin = { 'x-user-id': 'admin-1', 'x-user-roles': 'ADMIN' };

function setup() {
  const logger = createLogger('community-test');
  logger.level = 'silent';
  const repo = new InMemoryCommunityRepository();
  repo.clock = () => NOW;
  const centers = new FakeCenterDirectory();
  const donors = new FakeDonorDirectory();
  const matching = new FakeMatching();
  const publisher = new RecordingPublisher();
  const service = new CommunityService(repo, centers, donors, matching, publisher, logger, () => NOW);
  const app = createServiceApp({
    service: 'request-service',
    logger,
    routes: Router().use(communityRoutes(service))
  });
  const base = { city: 'Casablanca', address: 'Rue Tarik Ibn Ziad', lat: 33.58, lng: -7.61 };
  centers.centers.set('agent-1', {
    ...base,
    id: 'center-1',
    name: 'CRTS Casablanca-Settat',
    status: 'VERIFIED'
  });
  centers.centers.set('agent-2', { ...base, id: 'center-2', name: 'CRTS Rabat', status: 'VERIFIED' });
  centers.centers.set('agent-3', { ...base, id: 'center-3', name: 'Pending', status: 'PENDING' });
  const card = { phone: '+212 6 00 00 00 00', eligible: true, reasons: [] };
  donors.cards.set('donor-a', { ...card, donorId: 'donor-a', firstName: 'Salma', bloodType: 'O-' });
  donors.cards.set('donor-b', { ...card, donorId: 'donor-b', firstName: 'Omar', bloodType: 'A+' });
  donors.cards.set('family-1', { ...card, donorId: 'family-1', firstName: 'Khadija', bloodType: 'O-' });
  matching.donors = [{ donorId: 'donor-a', bloodType: 'O-', distanceKm: 2 }];
  return { app, repo, centers, donors, matching, publisher, service };
}

const body = {
  patientName: 'Mohamed El Idrissi',
  relation: 'FAMILY',
  bloodType: 'A+',
  unitsNeeded: 2,
  urgency: 'CRITICAL',
  hospitalName: 'CHU Ibn Rochd',
  centerId: 'center-1',
  contactPhone: '+212 6 61 00 00 00',
  deadline: '2026-12-17T18:00:00Z',
  notes: 'Opération demain matin'
};

async function publish(app: ReturnType<typeof setup>['app'], overrides = {}) {
  const res = await request(app)
    .post('/community')
    .set(family)
    .send({ ...body, ...overrides });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

describe('publishing a community request', () => {
  it('lets anyone signed in publish, linked to a verified centre, and alerts matched donors', async () => {
    const { app, matching, publisher } = setup();
    const res = await request(app).post('/community').set(family).send(body);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'OPEN',
      requesterName: 'Khadija',
      centerName: 'CRTS Casablanca-Settat',
      notifiedCount: 1,
      matchingAvailable: true
    });
    expect(matching.queries[0]).toMatchObject({ requiredTypes: ['A+'], excludeDonorIds: ['family-1'] });
    const matched = publisher.events.find((e) => e.type === 'donors.matched')!;
    expect(matched.payload).toMatchObject({ kind: 'COMMUNITY', hospitalName: 'CHU Ibn Rochd' });

    // A centre agent or an admin may publish too
    expect((await request(app).post('/community').set(agent).send(body)).status).toBe(201);
    expect((await request(app).post('/community').set(admin).send(body)).status).toBe(201);
  });

  it('refuses money (Law 03-94), unverified centres and bad deadlines', async () => {
    const { app } = setup();
    const money = await request(app)
      .post('/community')
      .set(family)
      .send({ ...body, notes: 'Je paie 500 DH' });
    expect(money.status).toBe(400);
    expect(money.body.error.code).toBe('MONEY_FORBIDDEN');
    expect(
      (
        await request(app)
          .post('/community')
          .set(family)
          .send({ ...body, centerId: 'center-3' })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/community')
          .set(family)
          .send({ ...body, deadline: '2026-12-15T00:00:00Z' })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/community')
          .set(family)
          .send({ ...body, deadline: '2027-01-30T00:00:00Z' })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/community')
          .set(family)
          .send({ ...body, contactPhone: 'abc' })
      ).status
    ).toBe(400);
    expect((await request(app).post('/community').send(body)).status).toBe(401);
  });

  it('allows 3 open requests per person', async () => {
    const { app } = setup();
    for (let i = 0; i < 3; i++) await publish(app);
    const res = await request(app).post('/community').set(family).send(body);
    expect(res.status).toBe(429);
  });

  it('detects money words in French, English and Arabic without false positives', () => {
    expect(mentionsMoney('500 dh')).toBe(true);
    expect(mentionsMoney('on vous paiera', 'récompense')).toBe(true);
    expect(mentionsMoney('مقابل 300 درهم')).toBe(true);
    expect(mentionsMoney('Madame Alaoui, hôpital du pays')).toBe(false);
  });
});

describe('answering (feed and responses)', () => {
  it('shows a feed without my own requests, with short patient names and no phone before accepting', async () => {
    const { app } = setup();
    const id = await publish(app);
    expect((await request(app).get('/community/feed').set(family)).body).toHaveLength(0);
    const feed = (await request(app).get('/community/feed').set(donorA)).body;
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      id,
      patientName: 'Mohamed I.',
      compatible: true,
      alerted: true,
      distanceKm: 2,
      contactPhone: null,
      myResponse: null
    });
  });

  it('gives the family phone and the centre address once a compatible, eligible donor accepts', async () => {
    const { app, publisher } = setup();
    const id = await publish(app);
    const res = await request(app)
      .post(`/community/${id}/responses`)
      .set(donorA)
      .send({ status: 'ACCEPTED' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      contactPhone: body.contactPhone,
      patientName: body.patientName,
      center: { name: 'CRTS Casablanca-Settat' }
    });
    const evt = publisher.events.find((e) => e.type === 'request.response')!;
    expect(evt.payload).toMatchObject({ kind: 'COMMUNITY', requesterId: 'family-1', status: 'ACCEPTED' });
    const feed = (await request(app).get('/community/feed').set(donorA)).body;
    expect(feed[0]).toMatchObject({
      myResponse: 'ACCEPTED',
      contactPhone: body.contactPhone,
      patientName: body.patientName
    });
  });

  it('refuses incompatible or ineligible donors, and the author', async () => {
    const { app, donors } = setup();
    const id = await publish(app, { bloodType: 'O-' });
    const incompatible = await request(app)
      .post(`/community/${id}/responses`)
      .set(donorB)
      .send({ status: 'ACCEPTED' });
    expect(incompatible.status).toBe(409);
    expect(incompatible.body.error.code).toBe('INCOMPATIBLE');
    // Declining is always possible
    expect(
      (await request(app).post(`/community/${id}/responses`).set(donorB).send({ status: 'DECLINED' })).status
    ).toBe(200);
    donors.cards.get('donor-a')!.eligible = false;
    expect(
      (await request(app).post(`/community/${id}/responses`).set(donorA).send({ status: 'ACCEPTED' })).status
    ).toBe(409);
    expect(
      (await request(app).post(`/community/${id}/responses`).set(family).send({ status: 'ACCEPTED' })).status
    ).toBe(400);
    const noProfile = { 'x-user-id': 'agent-1', 'x-user-roles': 'CENTER_AGENT' };
    expect(
      (await request(app).post(`/community/${id}/responses`).set(noProfile).send({ status: 'ACCEPTED' }))
        .status
    ).toBe(403);
  });
});

describe('the author', () => {
  it('sees who answered with their phone, marks arrivals, and closes the request', async () => {
    const { app, publisher } = setup();
    const id = await publish(app);
    await request(app).post(`/community/${id}/responses`).set(donorA).send({ status: 'ACCEPTED' });
    const mine = (await request(app).get('/community/mine').set(family)).body;
    expect(mine[0].responses[0]).toMatchObject({
      status: 'ACCEPTED',
      donorFirstName: 'Salma',
      donorPhone: '+212 6 00 00 00 00'
    });

    const responseId = mine[0].responses[0].id;
    expect(
      (await request(app).post(`/community/${id}/responses/${responseId}/arrived`).set(donorB)).status
    ).toBe(403);
    const arrived = await request(app).post(`/community/${id}/responses/${responseId}/arrived`).set(family);
    expect(arrived.body.status).toBe('ARRIVED');

    expect(
      (await request(app).post(`/community/${id}/close`).set(family).send({ reason: 'CANCELLED' })).status
    ).toBe(200);
    const closed = publisher.events.find((e) => e.type === 'request.closed')!;
    expect(closed.payload).toMatchObject({
      kind: 'COMMUNITY',
      reason: 'CANCELLED',
      pendingDonorIds: ['donor-a']
    });
    expect(
      (await request(app).post(`/community/${id}/close`).set(family).send({ reason: 'CANCELLED' })).status
    ).toBe(409);
  });
});

describe('the collection centre', () => {
  it('verifies the request, confirms donations for the patient and closes it when covered', async () => {
    const { app, publisher } = setup();
    const id = await publish(app, { unitsNeeded: 1 });
    await request(app).post(`/community/${id}/responses`).set(donorA).send({ status: 'ACCEPTED' });

    expect((await request(app).post(`/community/${id}/verify`).set(otherAgent)).status).toBe(404);
    const verified = await request(app).post(`/community/${id}/verify`).set(agent);
    expect(verified.body.verifiedBy).toBe('Karim Alaoui');
    expect(publisher.events.some((e) => e.type === 'community.verified')).toBe(true);
    expect((await request(app).get('/community/feed').set(donorB)).body[0].verified).toBe(true);

    const list = (await request(app).get('/community/center').set(agent)).body;
    expect(list).toHaveLength(1);
    const responseId = list[0].responses[0].id;
    const confirmed = await request(app).post(`/community/${id}/responses/${responseId}/confirm`).set(agent);
    expect(confirmed.body.requestStatus).toBe('FULFILLED');
    const donation = publisher.events.find((e) => e.type === 'donation.confirmed')!;
    expect(donation.payload).toMatchObject({ donorId: 'donor-a', forPatient: true, requestId: id });
    // Still listed for the centre after closing
    expect((await request(app).get('/community/center').set(agent)).body[0].status).toBe('FULFILLED');
  });

  it('can mark a donor not eligible on site', async () => {
    const { app } = setup();
    const id = await publish(app);
    await request(app).post(`/community/${id}/responses`).set(donorA).send({ status: 'ACCEPTED' });
    const responseId = (await request(app).get('/community/center').set(agent)).body[0].responses[0].id;
    const res = await request(app).post(`/community/${id}/responses/${responseId}/not-eligible`).set(agent);
    expect(res.body.status).toBe('NOT_ELIGIBLE');
    expect(
      (await request(app).post(`/community/${id}/responses/${responseId}/confirm`).set(agent)).status
    ).toBe(409);
  });
});

describe('reports and moderation', () => {
  it('suspends after 3 reports, once per user, and lets an admin restore or remove', async () => {
    const { app, publisher } = setup();
    const id = await publish(app);
    expect(
      (await request(app).post(`/community/${id}/report`).set(family).send({ reason: 'FAKE' })).status
    ).toBe(400);
    for (const who of [donorA, donorB]) {
      expect(
        (await request(app).post(`/community/${id}/report`).set(who).send({ reason: 'FAKE' })).body.suspended
      ).toBe(false);
    }
    expect(
      (await request(app).post(`/community/${id}/report`).set(donorA).send({ reason: 'FAKE' })).body
        .alreadyReported
    ).toBe(true);
    const third = await request(app).post(`/community/${id}/report`).set(agent).send({ reason: 'DUPLICATE' });
    expect(third.body.suspended).toBe(true);
    expect((await request(app).get('/community/feed').set(donorA)).body).toHaveLength(0);

    expect((await request(app).get('/community/moderation').set(donorA)).status).toBe(403);
    const queue = (await request(app).get('/community/moderation').set(admin)).body;
    expect(queue[0].reports).toHaveLength(3);
    expect(
      (await request(app).post(`/community/${id}/moderation`).set(admin).send({ action: 'RESTORE' })).body
        .status
    ).toBe('OPEN');

    await request(app)
      .post(`/community/${id}/report`)
      .set({ 'x-user-id': 'u9', 'x-user-roles': 'DONOR' })
      .send({ reason: 'MONEY' });
    const removed = await request(app)
      .post(`/community/${id}/moderation`)
      .set(admin)
      .send({ action: 'REMOVE' });
    expect(removed.body.status).toBe('REMOVED');
    expect(publisher.events.filter((e) => e.type === 'request.closed')).toHaveLength(1);
    expect((await request(app).get('/community/mine').set(family)).body).toHaveLength(0);
  });

  it('suspends a request asking for money at the first report', async () => {
    const { app } = setup();
    const id = await publish(app);
    const res = await request(app).post(`/community/${id}/report`).set(donorA).send({ reason: 'MONEY' });
    expect(res.body.suspended).toBe(true);
  });
});

describe('expiry', () => {
  it('closes requests at their deadline', async () => {
    const { app, service, repo } = setup();
    const id = await publish(app);
    repo.requests[0].deadline = '2026-12-16T08:00:00Z';
    expect(await service.expireOverdue()).toBe(1);
    expect((await repo.find(id))!.status).toBe('EXPIRED');
  });
});

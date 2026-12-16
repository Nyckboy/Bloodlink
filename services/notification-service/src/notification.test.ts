import request from 'supertest';
import { createLogger, createServiceApp } from '@bloodlink/common';
import { NotificationService } from './service';
import { notificationRoutes } from './routes';
import { emailOf, render } from './messages';
import {
  FakeDirectory,
  InMemoryNotificationStore,
  InMemoryPushStore,
  RecordingMailer,
  RecordingPush,
  RecordingRealtime
} from './testing';

function setup() {
  const logger = createLogger('notification-test');
  logger.level = 'silent';
  const store = new InMemoryNotificationStore();
  const pushStore = new InMemoryPushStore();
  const realtime = new RecordingRealtime();
  const push = new RecordingPush();
  const mailer = new RecordingMailer();
  const directory = new FakeDirectory();
  const service = new NotificationService({
    store,
    pushStore,
    realtime,
    push,
    mailer,
    directory,
    logger,
    appUrl: 'http://app.test'
  });
  const app = createServiceApp({
    service: 'notification-service',
    logger,
    routes: notificationRoutes(service, 'PUBLIC-KEY')
  });
  return { app, service, store, pushStore, realtime, push, mailer, directory };
}

const matched = {
  kind: 'URGENT' as const,
  hospitalName: null,
  requestId: 'req-1',
  centerId: 'center-1',
  centerName: 'CRTS Casablanca-Settat',
  centerCity: 'Casablanca',
  requiredTypes: ['O-' as const],
  urgency: 'CRITICAL' as const,
  deadline: '2026-12-16',
  donors: [
    { donorId: 'donor-1', bloodType: 'O-' as const, distanceKm: 1.2 },
    { donorId: 'donor-2', bloodType: 'O-' as const, distanceKm: 4 }
  ],
  wave: 1
};
const sub = { endpoint: 'https://push.example/abc', keys: { p256dh: 'p', auth: 'a' } };
const asDonor = { 'x-user-id': 'donor-1', 'x-user-roles': 'DONOR' };

describe('donors.matched (N-01)', () => {
  it('alerts each donor in-app, live, by push and by email, once', async () => {
    const { service, store, realtime, push, mailer, directory, pushStore } = setup();
    directory.contacts.set('donor-1', { firstName: 'Mouad', email: 'mouad@example.ma' });
    directory.contacts.set('donor-2', { firstName: 'Sara', email: null });
    await pushStore.save('donor-1', sub);

    expect(await service.onDonorsMatched(matched)).toBe(2);
    expect(await service.onDonorsMatched(matched)).toBe(0); // redelivered event

    expect(store.items).toHaveLength(2);
    expect(store.items[0]).toMatchObject({
      userId: 'donor-1',
      type: 'REQUEST_ALERT',
      link: '/donor',
      params: { centerName: 'CRTS Casablanca-Settat', distanceKm: 1.2, bloodTypes: ['O-'] }
    });
    expect(realtime.sent.map((s) => s.userId)).toEqual(['donor-1', 'donor-2']);
    expect(push.sent).toEqual([
      { endpoint: sub.endpoint, title: 'Besoin Critique : O- à CRTS Casablanca-Settat' }
    ]);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0].to).toBe('mouad@example.ma');
    expect(mailer.sent[0].text).toContain('Bonjour Mouad');
    expect(mailer.sent[0].text).toContain('http://app.test/donor');
  });

  it('keeps the in-app notification when email or push fail', async () => {
    const { service, store, mailer, push, directory, pushStore } = setup();
    directory.contacts.set('donor-1', { firstName: 'Mouad', email: 'mouad@example.ma' });
    await pushStore.save('donor-1', sub);
    mailer.fail = true;
    push.failWith = 500;
    expect(await service.onDonorsMatched({ ...matched, donors: [matched.donors[0]] })).toBe(1);
    expect(store.items).toHaveLength(1);
    expect(await pushStore.listFor('donor-1')).toHaveLength(1);
  });

  it('forgets a browser that unsubscribed (410)', async () => {
    const { service, push, pushStore } = setup();
    await pushStore.save('donor-1', sub);
    push.failWith = 410;
    await service.onDonorsMatched({ ...matched, donors: [matched.donors[0]] });
    expect(await pushStore.listFor('donor-1')).toHaveLength(0);
  });
});

describe('centre notifications (N-02)', () => {
  it('tells every agent of the centre about accepted and declined answers, live', async () => {
    const { service, store, realtime, directory } = setup();
    directory.agents.set('center-1', ['agent-1', 'agent-2']);
    const answer = {
      requestId: 'req-1',
      centerId: 'center-1',
      donorId: 'donor-1',
      kind: 'URGENT' as const,
      requesterId: null,
      status: 'ACCEPTED' as const,
      bloodType: 'O-' as const,
      distanceKm: 1.2
    };
    expect(await service.onRequestResponse(answer, 'evt-1')).toBe(2);
    expect(await service.onRequestResponse(answer, 'evt-1')).toBe(0);
    expect(await service.onRequestResponse({ ...answer, status: 'DONATED' }, 'evt-2')).toBe(0);
    expect(store.items.map((n) => [n.userId, n.link])).toEqual([
      ['agent-1', '/center/requests/req-1'],
      ['agent-2', '/center/requests/req-1']
    ]);
    expect(realtime.sent.filter((s) => s.event === 'request.updated')).toHaveLength(4);
  });

  it('warns agents when a stock goes low', async () => {
    const { service, store, directory } = setup();
    directory.agents.set('center-1', ['agent-1']);
    await service.onStockLow({ centerId: 'center-1', bloodType: 'A+', units: 9, minThreshold: 10 }, 'evt-3');
    expect(store.items[0]).toMatchObject({ userId: 'agent-1', type: 'STOCK_LOW', link: '/center' });
  });
});

describe('donor follow-up', () => {
  it('tells donors on their way that a cancelled request is closed, but not when it is fulfilled', async () => {
    const { service, store } = setup();
    const closed = {
      kind: 'URGENT' as const,
      requestId: 'req-1',
      centerId: 'center-1',
      pendingDonorIds: ['donor-1']
    };
    expect(await service.onRequestClosed({ ...closed, reason: 'FULFILLED' })).toBe(0);
    expect(await service.onRequestClosed({ ...closed, reason: 'CANCELLED' })).toBe(1);
    expect(store.items[0]).toMatchObject({ userId: 'donor-1', type: 'REQUEST_CLOSED' });
  });

  it('thanks the donor once per donation and announces eligibility', async () => {
    const { service, store } = setup();
    const donation = {
      donationId: 'don-1',
      donorId: 'donor-1',
      centerId: 'center-1',
      requestId: null,
      bloodType: 'O-' as const,
      volumeMl: 450,
      date: '2026-12-16',
      forPatient: false
    };
    expect(await service.onDonationConfirmed(donation)).toBe(true);
    expect(await service.onDonationConfirmed(donation)).toBe(false);
    expect(await service.onEligibleAgain({ donorId: 'donor-1', eligibleSince: '2027-02-14' })).toBe(true);
    expect(store.items.map((n) => n.type)).toEqual(['DONATION_CONFIRMED', 'ELIGIBLE_AGAIN']);
  });
});

describe('/notifications API', () => {
  it('requires a signed-in user', async () => {
    const { app } = setup();
    expect((await request(app).get('/notifications')).status).toBe(401);
  });

  it('lists my notifications with the unread count and marks them read', async () => {
    const { app, service } = setup();
    await service.onDonorsMatched(matched);
    const inbox = await request(app).get('/notifications').set(asDonor);
    expect(inbox.body.unread).toBe(1);
    expect(inbox.body.items).toHaveLength(1); // not donor-2's alert

    expect(
      (await request(app).post(`/notifications/${inbox.body.items[0].id}/read`).set(asDonor)).status
    ).toBe(204);
    expect((await request(app).get('/notifications').set(asDonor)).body.unread).toBe(0);
  });

  it('marks everything read', async () => {
    const { app, service } = setup();
    await service.onDonorsMatched(matched);
    await service.onEligibleAgain({ donorId: 'donor-1', eligibleSince: '2027-02-14' });
    await request(app).post('/notifications/read').set(asDonor);
    expect((await request(app).get('/notifications').set(asDonor)).body.unread).toBe(0);
  });

  it('gives the VAPID key and stores valid push subscriptions only', async () => {
    const { app, pushStore } = setup();
    expect((await request(app).get('/notifications/push/key').set(asDonor)).body).toEqual({
      publicKey: 'PUBLIC-KEY'
    });
    expect((await request(app).post('/notifications/push/subscribe').set(asDonor).send(sub)).status).toBe(
      204
    );
    expect(await pushStore.listFor('donor-1')).toHaveLength(1);
    const insecure = { ...sub, endpoint: 'http://push.example/abc' };
    expect(
      (await request(app).post('/notifications/push/subscribe').set(asDonor).send(insecure)).status
    ).toBe(400);
    await request(app).post('/notifications/push/unsubscribe').set(asDonor).send({ endpoint: sub.endpoint });
    expect(await pushStore.listFor('donor-1')).toHaveLength(0);
  });
});

describe('messages', () => {
  it('renders every type in French and Arabic, and emails in both', () => {
    const r = render('STOCK_LOW', { bloodType: 'A+', units: 9, minThreshold: 10 });
    expect(r.fr.title).toBe('Stock A+ bas : 9/10 poches');
    expect(r.ar.title).toContain('A+');
    const mail = emailOf('ELIGIBLE_AGAIN', {}, 'Sara', 'http://app.test', '/donor');
    expect(mail.subject).toBe('BloodLink · Vous pouvez donner à nouveau');
    expect(mail.text).toContain('مرحبًا Sara');
    expect(mail.text).toContain('03-94');
  });
});

describe('community requests', () => {
  it('alerts donors with a community alert that opens the community page', async () => {
    const { service, store } = setup();
    await service.onDonorsMatched({ ...matched, kind: 'COMMUNITY', hospitalName: 'CHU Ibn Rochd' });
    expect(store.items[0]).toMatchObject({ type: 'COMMUNITY_ALERT', link: '/community' });
    expect(render('COMMUNITY_ALERT', store.items[0].params).fr.body).toContain('CHU Ibn Rochd');
  });

  it('tells the author who is coming and when the centre confirms, and refreshes the centre live', async () => {
    const { service, store, realtime, directory } = setup();
    directory.agents.set('center-1', ['agent-1']);
    directory.contacts.set('donor-1', { firstName: 'Salma', email: null });
    const base = {
      kind: 'COMMUNITY' as const,
      requesterId: 'family-1',
      requestId: 'c-1',
      centerId: 'center-1',
      donorId: 'donor-1',
      bloodType: 'O-' as const,
      distanceKm: 2
    };
    expect(await service.onRequestResponse({ ...base, status: 'ACCEPTED' }, 'e1')).toBe(1);
    expect(await service.onRequestResponse({ ...base, status: 'ARRIVED' }, 'e2')).toBe(0);
    expect(await service.onRequestResponse({ ...base, status: 'DONATED' }, 'e3')).toBe(1);
    expect(store.items.map((n) => [n.userId, n.type])).toEqual([
      ['family-1', 'COMMUNITY_RESPONSE'],
      ['family-1', 'COMMUNITY_DONATED']
    ]);
    expect(render('COMMUNITY_RESPONSE', store.items[0].params).fr.title).toBe('Salma (O-) vient donner');
    expect(
      realtime.sent.filter((s) => s.event === 'community.updated' && s.userId === 'agent-1')
    ).toHaveLength(3);
  });

  it('tells the author the centre verified the request', async () => {
    const { service, store } = setup();
    expect(
      await service.onCommunityVerified({ requestId: 'c-1', requesterId: 'family-1', centerName: 'CRTS' })
    ).toBe(true);
    expect(store.items[0]).toMatchObject({ type: 'COMMUNITY_VERIFIED', userId: 'family-1' });
  });
});

describe('shortage forecast', () => {
  const forecast = {
    centerId: 'center-1',
    centerName: 'CRTS Casablanca-Settat',
    centerCity: 'Casablanca',
    lat: 33.58,
    lng: -7.61,
    bloodType: 'O-' as const,
    units: 5,
    dailyNeed: 1.8,
    daysLeft: 2,
    emptyOn: '2026-12-18',
    week: 2918
  };

  it('invites donors of the same type once a week and tells the agents', async () => {
    const { service, store, directory, mailer } = setup();
    directory.donorsByType.set('O-', [{ donorId: 'donor-1', distanceKm: 2 }]);
    directory.contacts.set('donor-1', { firstName: 'Salma', email: 'salma@example.ma' });
    directory.agents.set('center-1', ['agent-1']);
    expect(await service.onShortageForecast(forecast)).toBe(1);
    expect(await service.onShortageForecast(forecast)).toBe(0);
    expect(store.items.map((n) => [n.userId, n.type])).toEqual([
      ['donor-1', 'SHORTAGE_FORECAST'],
      ['agent-1', 'STOCK_FORECAST']
    ]);
    expect(mailer.sent[0].subject).toBe('BloodLink · O- bientôt en rupture à CRTS Casablanca-Settat');
    expect(render('STOCK_FORECAST', store.items[1].params).fr.body).toContain(
      '1 donneur(s) éligible(s) invité(s)'
    );
    expect(await service.onShortageForecast({ ...forecast, week: 2919 })).toBe(1);
  });
});

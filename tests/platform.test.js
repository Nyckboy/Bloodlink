const { startPlatform, login, inHours } = require('./platform');
const request = require('supertest');

let p;
let app;
const tokens = {};
const auth = key => ({ Authorization: `Bearer ${tokens[key]}` });
const db = name => p.services[name].ctx;

beforeAll(async () => {
  p = await startPlatform('platform');
  app = p.gateway;
  for (const [key, email] of Object.entries({
    donor: 'donneur@bloodlink.ma',
    salma: 'salma@bloodlink.ma',
    omar: 'omar@bloodlink.ma',
    center: 'centre@bloodlink.ma',
    admin: 'admin@bloodlink.ma'
  })) {
    tokens[key] = await login(request, app, email);
  }
});

afterAll(async () => {
  await p.stop();
});

describe('API gateway', () => {
  test('sends security headers and hides the framework', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.services).toHaveLength(8);
    expect(res.body.services.every(s => s.status === 'up')).toBe(true);
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  test('serves the web app', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('BloodLink');
  });

  test('private routes need a token, and roles are enforced at the edge', async () => {
    expect((await request(app).get('/api/community/feed')).status).toBe(401);
    expect((await request(app).get('/api/platform/admin/overview').set(auth('donor'))).status).toBe(403);
    expect((await request(app).get('/api/platform/center/overview').set(auth('donor'))).status).toBe(403);
    expect((await request(app).get('/api/unknown').set(auth('donor'))).status).toBe(404);
  });

  test('a forged identity header from the browser is ignored', async () => {
    const res = await request(app).get('/api/platform/admin/overview')
      .set(auth('donor')).set('x-user-role', 'ADMIN').set('x-internal-token', 'guess');
    expect(res.status).toBe(403);
  });

  test('internal routes are not reachable without the internal token', async () => {
    const port = new URL(process.env.DONOR_URL).port;
    const res = await fetch(`http://127.0.0.1:${port}/internal/donors/snapshot`);
    expect(res.status).toBe(403);
  });
});

describe('auth-service', () => {
  test('malformed JSON gets a JSON 400, not a stack trace', async () => {
    const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.js/);
  });

  test('register rejects non-string or oversized fields', async () => {
    const res = await request(app).post('/api/auth/register').send({
      nom: 'x'.repeat(500), email: 'a@b.ma', password: 'Password123', cndp_accepted: true, groupe_sanguin: 'O+', ville: 'Rabat'
    });
    expect(res.status).toBe(400);
  });

  test('registration saga: account in auth-service + profile in donor-service + referral', async () => {
    const res = await request(app).post('/api/auth/register').send({
      nom: 'Nouveau Donneur', email: 'nouveau@bloodlink.ma', password: 'Password123', cndp_accepted: true,
      groupe_sanguin: 'O-', ville: 'Rabat', sexe: 'F', date_naissance: '1999-01-01', poids: 60, ref_code: 'BL00001'
    });
    expect(res.status).toBe(201);
    expect(res.body.user.groupe_sanguin).toBe('O-');
    expect(res.body.user.eligibility.eligible).toBe(true);
    const id = res.body.user.id;
    expect(await db('donor').get('SELECT user_id FROM donors WHERE user_id = ?', [id])).toBeTruthy();
    await p.idle();
    // matching read model and reward referral were updated by events
    expect(await db('matching').get('SELECT user_id FROM donor_projection WHERE user_id = ?', [id])).toBeTruthy();
    expect((await db('reward').get('SELECT referrer_id FROM referrals WHERE referred_id = ?', [id])).referrer_id).toBe(1);
    const notif = await db('notification').get(`SELECT * FROM notifications WHERE user_id = 1 AND type = 'REFERRAL'`);
    expect(notif.title).toMatch(/Nouveau Donneur/);
  });

  test('a center agent registration creates a PENDING center in inventory-service', async () => {
    const res = await request(app).post('/api/auth/register').send({
      nom: 'Agent Fes', email: 'agent.fes@bloodlink.ma', password: 'Password123', cndp_accepted: true,
      role: 'CENTER_AGENT', center_name: 'CRTS Fès-Meknès', ville: 'Fès'
    });
    expect(res.status).toBe(201);
    const center = await db('inventory').get(`SELECT * FROM blood_centers WHERE name = 'CRTS Fès-Meknès'`);
    expect(center.status).toBe('PENDING');
    expect(res.body.user.center_id).toBe(center.id);
  });
});

describe('Community requests (everyone at the same level, medically safe)', () => {
  let requestId;

  test('a request must name a verified center (M-02)', async () => {
    const res = await request(app).post('/api/community').set(auth('omar')).send({
      patient_name: 'Test Patient', groupe_sanguin: 'O+', hospital_name: 'CHU', contact_phone: '+212600000000', date_limite: inHours(20)
    });
    expect(res.status).toBe(400);
  });

  test('a request asking for money is refused (Law 03-94)', async () => {
    const res = await request(app).post('/api/community').set(auth('omar')).send({
      patient_name: 'Test Patient', groupe_sanguin: 'O+', hospital_name: 'CHU', center_id: 1,
      contact_phone: '+212600000000', date_limite: inHours(20), notes: 'we will pay 500 dh'
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/03-94/);
  });

  test('any user can post a valid request; matched donors are alerted by event', async () => {
    const res = await request(app).post('/api/community').set(auth('omar')).send({
      patient_name: 'Test Patient', groupe_sanguin: 'AB+', hospital_name: 'CHU Ibn Sina', center_id: 1,
      contact_phone: '+212600000000', date_limite: inHours(20), unites_demandees: 1, urgence: 'High'
    });
    expect(res.status).toBe(201);
    requestId = res.body.request.id;
    expect(res.body.request.center_name).toMatch(/CRTS Rabat/);
    expect(res.body.request.notified_count).toBeGreaterThan(0);
    await p.idle();
    const alert = await db('notification').get(
      `SELECT COUNT(*) AS n FROM notifications WHERE type = 'COMMUNITY_ALERT' AND dedupe_key LIKE ?`, [`community-alert-${requestId}-%`]
    );
    expect(alert.n).toBe(res.body.request.notified_count);
  });

  test('a compatible eligible donor can accept', async () => {
    const res = await request(app).post(`/api/community/${requestId}/respond`).set(auth('donor')).send({ action: 'ACCEPTED' });
    expect(res.status).toBe(200);
    expect(res.body.contact_phone).toBe('+212600000000');
  });

  test('only the receiving center can verify the patient', async () => {
    expect((await request(app).post(`/api/platform/center/community/${requestId}/verify`).set(auth('donor'))).status).toBe(403);
    const ok = await request(app).post(`/api/platform/center/community/${requestId}/verify`).set(auth('center'));
    expect(ok.status).toBe(200);
    const row = await db('request').get(`SELECT verified_at, verified_by FROM community_requests WHERE id = ?`, [requestId]);
    expect(row.verified_at).toBeTruthy();
    expect(row.verified_by).toMatch(/CRTS/);
    const feed = await request(app).get('/api/community/feed?scope=all').set(auth('salma'));
    expect(feed.body.feed.find(r => r.id === requestId).verified_at).toBeTruthy();
  });

  test('the requester marks "arrived"; the center confirms; stock follows by event (M-03)', async () => {
    const before = await db('inventory').get(`SELECT unites FROM blood_stocks WHERE center_id = 1 AND groupe_sanguin = 'O-'`);
    const resp = await db('request').get(`SELECT id FROM community_responses WHERE request_id = ?`, [requestId]);
    expect((await request(app).post(`/api/community/${requestId}/responses/${resp.id}/arrived`).set(auth('omar'))).status).toBe(200);
    expect((await request(app).post(`/api/community/${requestId}/responses/${resp.id}/arrived`).set(auth('salma'))).status).toBe(403);

    const confirmed = await request(app).post(`/api/platform/center/community-responses/${resp.id}/confirm`).set(auth('center'));
    expect(confirmed.status).toBe(200);
    expect(await db('donor').get(`SELECT * FROM donations WHERE community_request_id = ?`, [requestId])).toBeTruthy();
    expect((await db('request').get(`SELECT statut FROM community_requests WHERE id = ?`, [requestId])).statut).toBe('COUVERTE');

    await p.idle();
    const after = await db('inventory').get(`SELECT unites FROM blood_stocks WHERE center_id = 1 AND groupe_sanguin = 'O-'`);
    expect(after.unites).toBe(before.unites + 1);
    const thanks = await db('notification').get(`SELECT COUNT(*) AS n FROM notifications WHERE user_id = 1 AND type = 'DONATION_CONFIRMED'`);
    expect(thanks.n).toBe(1);
    const requester = await db('notification').get(`SELECT COUNT(*) AS n FROM notifications WHERE user_id = 3 AND type = 'COMMUNITY_DONATED'`);
    expect(requester.n).toBe(1);
  });

  test('after donating, the donor is blocked by the recovery period (everywhere)', async () => {
    const me = await request(app).get('/api/auth/me').set(auth('donor'));
    expect(me.body.user.eligibility.eligible).toBe(false);
    expect(me.body.user.eligibility.reasons.join(' ')).toMatch(/60 days/);
    // matching-service read model also knows it: Youssef is no longer matched
    const { donors } = await require('@bloodlink/shared').clients.matching.post('/internal/match', { groupe_sanguin: 'O-', ville: 'Rabat' });
    expect(donors.map(d => d.id)).not.toContain(1);
  });

  test('one "asks for money" report suspends a request and alerts the admins', async () => {
    const res = await request(app).post('/api/community/1/report').set(auth('salma')).send({ reason: 'MONEY' });
    expect(res.status).toBe(200);
    expect((await db('request').get(`SELECT statut FROM community_requests WHERE id = 1`)).statut).toBe('SUSPENDUE');
    await p.idle();
    expect(await db('notification').get(`SELECT id FROM notifications WHERE user_id = 5 AND type = 'MODERATION'`)).toBeTruthy();
    const queue = await request(app).get('/api/platform/admin/moderation').set(auth('admin'));
    expect(queue.body.items.some(i => i.id === 1)).toBe(true);
  });
});

describe('Center workspace (API composition)', () => {
  test('the center overview combines inventory, request and donor services', async () => {
    const res = await request(app).get('/api/platform/center/overview').set(auth('center'));
    expect(res.status).toBe(200);
    expect(res.body.stocks).toHaveLength(8);
    expect(res.body.stocks[0].forecast).toHaveProperty('status');
    expect(res.body.requests.length).toBeGreaterThan(0);
    expect(res.body.recentDonations.length).toBeGreaterThan(0);
    expect(res.body.degraded).toEqual([]);
  });

  test('urgent request -> donor accepts -> center confirms', async () => {
    const created = await request(app).post('/api/platform/center/requests').set(auth('center'))
      .send({ groupe_sanguin: 'B-', unites_demandees: 1, urgence: 'Critical' });
    expect(created.status).toBe(201);
    const id = created.body.request.id;
    const accepted = await request(app).post(`/api/platform/donor/alerts/${id}/respond`).set(auth('omar')).send({ action: 'ACCEPTED' });
    expect(accepted.status).toBe(200);
    const resp = await db('request').get(`SELECT id FROM request_responses WHERE request_id = ? AND donor_id = 3`, [id]);
    const confirm = await request(app).post(`/api/platform/center/responses/${resp.id}/confirm`).set(auth('center'));
    expect(confirm.status).toBe(200);
    expect((await db('request').get(`SELECT statut FROM urgent_requests WHERE id = ?`, [id])).statut).toBe('COUVERTE');
    // a second confirmation of an ineligible donor is refused by donor-service (Moroccan interval)
    const again = await request(app).post(`/api/platform/center/donors/3/donate`).set(auth('center'));
    expect(again.status).toBe(400);
    expect(again.body.message).toMatch(/Recovery period/);
  });

  test('bags sent to a hospital are traced back to their donors (F-01)', async () => {
    const res = await request(app).post('/api/platform/center/stock/adjust').set(auth('center'))
      .send({ groupe_sanguin: 'O-', delta: -1, dispatched_to: 'CHU Avicenne' });
    expect(res.status).toBe(200);
    expect(res.body.dispatchedDonors).toBe(1);
    await p.idle();
    expect(await db('notification').get(`SELECT id FROM notifications WHERE type = 'BLOOD_JOURNEY'`)).toBeTruthy();
  });
});

describe('Donor dashboard (API composition)', () => {
  test('combines donor data, alerts from request-service and badges from reward-service', async () => {
    const res = await request(app).get('/api/platform/donor/overview').set(auth('donor'));
    expect(res.status).toBe(200);
    expect(res.body.history.length).toBeGreaterThanOrEqual(4);
    expect(res.body.badges.find(b => b.id === 'first_drop').earned).toBe(true);
    expect(res.body.badges.find(b => b.id === 'ambassador').earned).toBe(true);
    expect(res.body.referral.invited).toBe(1);
    expect(Array.isArray(res.body.alerts)).toBe(true);
    expect(res.body.degraded).toEqual([]);
  });

  test('graceful degradation: if reward-service is down the dashboard still loads', async () => {
    await p.services.reward.stop();
    try {
      const res = await request(app).get('/api/platform/donor/overview').set(auth('salma'));
      expect(res.status).toBe(200);
      expect(res.body.degraded).toContain('badges');
      expect(res.body.history).toBeDefined();
    } finally {
      await p.services.reward.start({ port: Number(new URL(process.env.REWARD_URL).port) });
    }
  });

  test('a donor can book, see and cancel an appointment', async () => {
    const d = new Date(Date.now() + 5 * 86400000);
    const date = d.toISOString().split('T')[0];
    const booked = await request(app).post('/api/platform/donor/appointments').set(auth('salma'))
      .send({ center_id: 1, slot_date: date, slot_time: '10:00' });
    expect(booked.status).toBe(201);
    const slots = await request(app).get(`/api/platform/donor/centers/1/slots?date=${date}`).set(auth('salma'));
    expect(slots.body.slots.find(s => s.time === '10:00').left).toBe(3);
    const appt = await db('donor').get(`SELECT id FROM appointments WHERE donor_id = 2 AND statut = 'BOOKED'`);
    expect((await request(app).post(`/api/platform/donor/appointments/${appt.id}/cancel`).set(auth('salma'))).status).toBe(200);
  });
});

describe('Shortage forecast (inventory-service -> notification-service via matching)', () => {
  test('O− is forecast to run short with the demo history', async () => {
    const res = await request(app).get('/api/platform/center/overview').set(auth('center'));
    const oNeg = res.body.stocks.find(s => s.groupe_sanguin === 'O-').forecast;
    expect(oNeg.dailyNeed).toBeGreaterThan(0);
    expect(oNeg.status).toBe('SHORTAGE_SOON');
  });

  test('stock.low invites only same-type eligible donors, once a week', async () => {
    const first = await p.services.inventory.runShortageForecast();
    expect(first.shortages.length).toBeGreaterThan(0);
    await p.idle();
    const invited = await db('notification').all(`SELECT user_id, title FROM notifications WHERE type = 'SHORTAGE_FORECAST'`);
    const oNegInvites = invited.filter(n => n.title.startsWith('O-'));
    expect(oNegInvites.map(n => n.user_id)).toContain(2); // Salma (O−, eligible)
    expect(oNegInvites.map(n => n.user_id)).not.toContain(3); // Omar is B−
    expect(oNegInvites.map(n => n.user_id)).not.toContain(1); // Youssef just donated
    expect(invited.some(n => n.user_id === 4)).toBe(true); // the agent of the center
    await p.services.inventory.runShortageForecast();
    await p.idle();
    const again = await db('notification').get(`SELECT COUNT(*) AS n FROM notifications WHERE type = 'SHORTAGE_FORECAST'`);
    expect(again.n).toBe(invited.length);
  });
});

describe('Admin (audit-service composition)', () => {
  test('national dashboard and the audit trail fed by every service', async () => {
    await p.idle();
    const res = await request(app).get('/api/platform/admin/overview').set(auth('admin'));
    expect(res.status).toBe(200);
    expect(res.body.kpis.verifiedCenters).toBe(2);
    const count = async (service, sql) => (await db(service).get(sql)).n;
    const { kpis } = res.body;
    expect(kpis.fulfilledRequests).toBe(
      await count('request', `SELECT COUNT(*) AS n FROM urgent_requests WHERE statut = 'COUVERTE'`)
      + await count('request', `SELECT COUNT(*) AS n FROM community_requests WHERE statut = 'COUVERTE'`));
    expect(kpis.confirmedDonations).toBe(await count('donor', `SELECT COUNT(*) AS n FROM donations WHERE statut = 'CONFIRMED'`));
    expect(kpis.newDonors30d).toBe(await count('donor', `SELECT COUNT(*) AS n FROM donors WHERE created_at >= datetime('now', '-30 days')`));
    expect(kpis.pendingCenters).toBe(await count('inventory', `SELECT COUNT(*) AS n FROM blood_centers WHERE status = 'PENDING'`));
    expect(Number(kpis.stockDays)).toBeCloseTo((parseFloat(kpis.nationalStockHealth) * 7) / 100, 1);
    expect(res.body.centers.length).toBeGreaterThanOrEqual(6);
    const services = new Set((await db('audit').all('SELECT DISTINCT service FROM audit_logs')).map(r => r.service));
    for (const s of ['auth-service', 'request-service', 'inventory-service']) expect(services.has(s)).toBe(true);
    const csv = await request(app).get('/api/platform/admin/audit.csv').set(auth('admin'));
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('COMMUNITY_DONATION_CONFIRMED');
  });

  test('approving a center (inventory-service) updates the agent session flag (auth-service) by event', async () => {
    const center = await db('inventory').get(`SELECT id FROM blood_centers WHERE name = 'CRTS Fès-Meknès'`);
    expect((await request(app).post(`/api/platform/admin/centers/${center.id}/approve`).set(auth('admin'))).status).toBe(200);
    await p.idle();
    const agent = await db('auth').get(`SELECT center_verified FROM users WHERE email = 'agent.fes@bloodlink.ma'`);
    expect(agent.center_verified).toBe(1);
  });
});

describe('Free web push (notification-service)', () => {
  test('exposes a VAPID public key', async () => {
    const res = await request(app).get('/api/platform/push/key');
    expect(res.status).toBe(200);
    expect(res.body.publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
  });

  test('rejects an invalid subscription and stores a valid one', async () => {
    const bad = await request(app).post('/api/platform/push/subscribe').set(auth('donor')).send({ subscription: { endpoint: 'http://evil' } });
    expect(bad.status).toBe(400);
    const sub = { endpoint: 'https://push.example.com/abc', keys: { p256dh: 'key', auth: 'secret' } };
    expect((await request(app).post('/api/platform/push/subscribe').set(auth('donor')).send({ subscription: sub })).status).toBe(200);
    expect((await request(app).post('/api/platform/push/unsubscribe').set(auth('donor')).send({ endpoint: sub.endpoint })).status).toBe(200);
    expect((await db('notification').get(`SELECT COUNT(*) AS n FROM push_subscriptions`)).n).toBe(0);
  });
});

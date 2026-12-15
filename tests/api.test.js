const { useTestDatabase, login, inHours } = require('./helpers');
useTestDatabase('api');

const request = require('supertest');
const app = require('../src/server');
const { initDB, run, get, db } = require('../src/config/db');
const { seedMovementHistory, forecastCenter, recordMovement, runShortageAlerts } = require('../src/services/forecast');

let tokens = {};

beforeAll(async () => {
  await initDB();
  await seedMovementHistory();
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

afterAll(() => new Promise(resolve => db.close(resolve)));

const auth = key => ({ Authorization: `Bearer ${tokens[key]}` });

describe('Security', () => {
  test('sends security headers and hides the framework', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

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

  test('private routes need a token, and roles are enforced', async () => {
    expect((await request(app).get('/api/community/feed')).status).toBe(401);
    expect((await request(app).get('/api/platform/admin/overview').set(auth('donor'))).status).toBe(403);
    expect((await request(app).get('/api/platform/center/overview').set(auth('donor'))).status).toBe(403);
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

  test('any user can post a valid request', async () => {
    const res = await request(app).post('/api/community').set(auth('omar')).send({
      patient_name: 'Test Patient', groupe_sanguin: 'AB+', hospital_name: 'CHU Ibn Sina', center_id: 1,
      contact_phone: '+212600000000', date_limite: inHours(20), unites_demandees: 1, urgence: 'High'
    });
    expect(res.status).toBe(201);
    requestId = res.body.request ? res.body.request.id : res.body.id;
    expect(requestId).toBeTruthy();
  });

  test('a compatible eligible donor can accept', async () => {
    const res = await request(app).post(`/api/community/${requestId}/respond`).set(auth('donor')).send({ action: 'ACCEPTED' });
    expect(res.status).toBe(200);
  });

  test('only the receiving center can verify the patient', async () => {
    expect((await request(app).post(`/api/platform/center/community/${requestId}/verify`).set(auth('donor'))).status).toBe(403);
    const ok = await request(app).post(`/api/platform/center/community/${requestId}/verify`).set(auth('center'));
    expect(ok.status).toBe(200);
    const row = await get(`SELECT verified_at, verified_by FROM community_requests WHERE id = ?`, [requestId]);
    expect(row.verified_at).toBeTruthy();
    expect(row.verified_by).toMatch(/CRTS/);
    // donors must actually see the badge in their feed
    const feed = await request(app).get('/api/community/feed?scope=all').set(auth('salma'));
    const item = feed.body.feed.find(r => r.id === requestId);
    expect(item.verified_at).toBeTruthy();
  });

  test('the requester can only mark "arrived"; the center confirms the donation (M-03)', async () => {
    const resp = await get(`SELECT id FROM community_responses WHERE request_id = ?`, [requestId]);
    const arrived = await request(app).post(`/api/community/${requestId}/responses/${resp.id}/arrived`).set(auth('omar'));
    expect(arrived.status).toBe(200);
    const notAuthor = await request(app).post(`/api/community/${requestId}/responses/${resp.id}/arrived`).set(auth('salma'));
    expect(notAuthor.status).toBe(403);

    const confirmed = await request(app).post(`/api/platform/center/community-responses/${resp.id}/confirm`).set(auth('center'));
    expect(confirmed.status).toBe(200);
    const donation = await get(`SELECT * FROM donations WHERE community_request_id = ?`, [requestId]);
    expect(donation).toBeTruthy();
    const closed = await get(`SELECT statut FROM community_requests WHERE id = ?`, [requestId]);
    expect(closed.statut).not.toBe('OUVERTE');
  });

  test('after donating, the donor is blocked by the recovery period', async () => {
    const me = await request(app).get('/api/auth/me').set(auth('donor'));
    expect(me.body.user.eligibility.eligible).toBe(false);
    expect(me.body.user.eligibility.reasons.join(' ')).toMatch(/60 days/);
  });

  test('one "asks for money" report suspends a request immediately', async () => {
    const res = await request(app).post('/api/community/1/report').set(auth('salma')).send({ reason: 'MONEY' });
    expect(res.status).toBe(200);
    const row = await get(`SELECT statut FROM community_requests WHERE id = 1`);
    expect(row.statut).toBe('SUSPENDUE');
  });
});

describe('Shortage forecast', () => {
  test('rare types are forecast to run short with the demo history', async () => {
    const forecast = await forecastCenter(1);
    const oNeg = forecast.find(f => f.groupe_sanguin === 'O-');
    expect(oNeg.dailyNeed).toBeGreaterThan(0);
    expect(oNeg.daysLeft).not.toBeNull();
    expect(oNeg.status).toBe('SHORTAGE_SOON');
  });

  test('a type whose collections cover its use is stable', async () => {
    await run(`DELETE FROM stock_movements WHERE center_id = 1 AND groupe_sanguin = 'AB+'`);
    await recordMovement(1, 'AB+', -2, 'OUT');
    await recordMovement(1, 'AB+', 2, 'DONATION');
    const abPos = (await forecastCenter(1)).find(f => f.groupe_sanguin === 'AB+');
    expect(abPos.daysLeft).toBeNull();
    expect(abPos.status).toBe('STABLE');
  });

  test('the centre overview returns the forecast on each stock', async () => {
    const res = await request(app).get('/api/platform/center/overview').set(auth('center'));
    expect(res.status).toBe(200);
    expect(res.body.stocks[0].forecast).toHaveProperty('status');
  });

  test('shortage alerts invite only same-type eligible donors, once a week', async () => {
    const first = await runShortageAlerts();
    expect(first.shortages.length).toBeGreaterThan(0);
    const again = await runShortageAlerts();
    expect(again.invited).toBe(0); // dedupe: no second invitation the same week
    const wrongType = await get(
      `SELECT COUNT(*) AS n FROM notifications n JOIN users u ON n.user_id = u.id
        WHERE n.type = 'SHORTAGE_FORECAST' AND u.role = 'DONOR' AND n.title LIKE 'O-%' AND u.groupe_sanguin != 'O-'`
    );
    expect(wrongType.n).toBe(0);
  });
});

describe('Free web push', () => {
  test('exposes a VAPID public key', async () => {
    const res = await request(app).get('/api/platform/push/key');
    expect(res.status).toBe(200);
    expect(res.body.publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
  });

  test('rejects an invalid subscription and stores a valid one', async () => {
    const bad = await request(app).post('/api/platform/push/subscribe').set(auth('donor')).send({ subscription: { endpoint: 'http://evil' } });
    expect(bad.status).toBe(400);
    const sub = { endpoint: 'https://push.example.com/abc', keys: { p256dh: 'key', auth: 'secret' } };
    const ok = await request(app).post('/api/platform/push/subscribe').set(auth('donor')).send({ subscription: sub });
    expect(ok.status).toBe(200);
    const off = await request(app).post('/api/platform/push/unsubscribe').set(auth('donor')).send({ endpoint: sub.endpoint });
    expect(off.status).toBe(200);
    expect((await get(`SELECT COUNT(*) AS n FROM push_subscriptions`)).n).toBe(0);
  });
});

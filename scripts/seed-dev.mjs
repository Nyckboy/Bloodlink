#!/usr/bin/env node
/**
 * Dev seed: creates test blood centres ("agencies"), each with its own CENTER_AGENT login,
 * verified by the admin and filled with realistic stock. Safe to run several times.
 *
 *   npm run seed:dev
 *
 * Needs the local stack running (Keycloak on :8080, gateway on :8000). DEV ONLY: test passwords.
 */
const KEYCLOAK = process.env.KEYCLOAK_URL ?? 'http://localhost:8080';
const GATEWAY = process.env.GATEWAY_URL ?? 'http://localhost:8000';
const KC_ADMIN = process.env.KEYCLOAK_ADMIN ?? 'admin';
const KC_ADMIN_PASSWORD = process.env.KEYCLOAK_ADMIN_PASSWORD ?? 'admin_dev';
const REALM = 'bloodlink';
const PASSWORD = 'BloodLink2026!'; // same test password as the realm's demo users
const APP_ADMIN = 'admin@bloodlink.ma';

const AGENCIES = [
  {
    agent: { email: 'casablanca@bloodlink.ma', firstName: 'Karim', lastName: 'Alaoui' },
    center: {
      name: 'CRTS Casablanca-Settat',
      city: 'Casablanca',
      address: 'Rue Tarik Ibn Ziad',
      lat: 33.5883,
      lng: -7.6114,
      phone: '+212 5 22 27 10 10',
      openingHours: 'Lun–Sam 8h–18h'
    },
    // bags per blood type, and thresholds that differ from the default 10
    stock: { 'O-': 11, 'O+': 55, 'A-': 18, 'A+': 48, 'B-': 6, 'B+': 30, 'AB-': 4, 'AB+': 16 },
    thresholds: { 'O-': 20, 'O+': 35, 'A+': 30, 'B+': 20 }
  }
];

async function call(url, { method = 'GET', token, json, form } = {}) {
  const res = await fetch(url, {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(json !== undefined && { 'Content-Type': 'application/json' })
    },
    body: json !== undefined ? JSON.stringify(json) : form ? new URLSearchParams(form) : undefined
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  return { status: res.status, ok: res.ok, body, headers: res.headers };
}

async function must(promise, what) {
  const r = await promise;
  if (!r.ok) throw new Error(`${what} failed (${r.status}): ${JSON.stringify(r.body)}`);
  return r;
}

async function token(realm, clientId, username, password) {
  const r = await must(
    call(`${KEYCLOAK}/realms/${realm}/protocol/openid-connect/token`, {
      method: 'POST',
      form: { grant_type: 'password', client_id: clientId, username, password }
    }),
    `login ${username}`
  );
  return r.body.access_token;
}

/** Creates the Keycloak user if needed and makes sure it has the CENTER_AGENT role. */
async function ensureAgent(kcToken, { email, firstName, lastName }) {
  const base = `${KEYCLOAK}/admin/realms/${REALM}`;
  let [user] = (
    await must(
      call(`${base}/users?exact=true&email=${encodeURIComponent(email)}`, { token: kcToken }),
      'find user'
    )
  ).body;
  if (!user) {
    await must(
      call(`${base}/users`, {
        method: 'POST',
        token: kcToken,
        json: {
          username: email,
          email,
          firstName,
          lastName,
          enabled: true,
          emailVerified: true,
          credentials: [{ type: 'password', value: PASSWORD, temporary: false }]
        }
      }),
      'create user'
    );
    [user] = (
      await must(
        call(`${base}/users?exact=true&email=${encodeURIComponent(email)}`, { token: kcToken }),
        'find user'
      )
    ).body;
    console.log(`  + Keycloak user ${email}`);
  } else {
    console.log(`  = Keycloak user ${email} already exists`);
  }
  // Keycloak gives every new user the default roles (which include DONOR): an agent is not a donor.
  const defaults = (
    await must(call(`${base}/roles/default-roles-bloodlink`, { token: kcToken }), 'get default role')
  ).body;
  const assigned = (
    await must(call(`${base}/users/${user.id}/role-mappings/realm`, { token: kcToken }), 'get roles')
  ).body;
  if (assigned.some((r) => r.name === defaults.name)) {
    await must(
      call(`${base}/users/${user.id}/role-mappings/realm`, {
        method: 'DELETE',
        token: kcToken,
        json: [defaults]
      }),
      'remove default roles'
    );
    console.log('  - default DONOR role removed');
  }
  const role = (await must(call(`${base}/roles/CENTER_AGENT`, { token: kcToken }), 'get role')).body;
  const current = (
    await must(call(`${base}/users/${user.id}/role-mappings/realm`, { token: kcToken }), 'get roles')
  ).body;
  if (!current.some((r) => r.name === 'CENTER_AGENT')) {
    await must(
      call(`${base}/users/${user.id}/role-mappings/realm`, { method: 'POST', token: kcToken, json: [role] }),
      'assign role'
    );
    console.log('  + role CENTER_AGENT');
  }
}

async function seedAgency(kcToken, adminToken, a) {
  console.log(`\n${a.center.name}`);
  await ensureAgent(kcToken, a.agent);
  const agentToken = await token(REALM, 'bloodlink-web', a.agent.email, PASSWORD);

  let center = await call(`${GATEWAY}/api/centers/mine`, { token: agentToken });
  if (center.status === 404) {
    center = await must(
      call(`${GATEWAY}/api/centers`, { method: 'POST', token: agentToken, json: a.center }),
      'register centre'
    );
    console.log('  + centre registered');
  } else if (!center.ok) {
    throw new Error(`get centre failed (${center.status}): ${JSON.stringify(center.body)}`);
  } else {
    console.log('  = centre already registered');
  }
  if (center.body.status !== 'VERIFIED') {
    await must(
      call(`${GATEWAY}/api/centers/${center.body.id}/status`, {
        method: 'PATCH',
        token: adminToken,
        json: { status: 'VERIFIED' }
      }),
      'verify centre'
    );
    console.log('  + verified by admin');
  }

  for (const [bloodType, minThreshold] of Object.entries(a.thresholds ?? {})) {
    await must(
      call(`${GATEWAY}/api/stocks/mine/${encodeURIComponent(bloodType)}/threshold`, {
        method: 'PATCH',
        token: agentToken,
        json: { minThreshold }
      }),
      `threshold ${bloodType}`
    );
  }
  const stocks = (await must(call(`${GATEWAY}/api/stocks/mine`, { token: agentToken }), 'get stock')).body;
  for (const s of stocks) {
    const delta = (a.stock[s.bloodType] ?? 0) - s.units;
    if (s.units === 0 && delta > 0) {
      await must(
        call(`${GATEWAY}/api/stocks/mine/movements`, {
          method: 'POST',
          token: agentToken,
          json: { bloodType: s.bloodType, delta }
        }),
        `stock ${s.bloodType}`
      );
    }
  }
  const final = (await must(call(`${GATEWAY}/api/stocks/mine`, { token: agentToken }), 'get stock')).body;
  console.log(
    '  stock: ' +
      final
        .map(
          (s) =>
            `${s.bloodType}=${s.units}/${s.minThreshold}${s.status === 'HEALTHY' ? '' : ` (${s.status})`}`
        )
        .join('  ')
  );
  console.log(`  login: ${a.agent.email} / ${PASSWORD}`);
}

try {
  const kcToken = await token('master', 'admin-cli', KC_ADMIN, KC_ADMIN_PASSWORD);
  const adminToken = await token(REALM, 'bloodlink-web', APP_ADMIN, PASSWORD);
  for (const a of AGENCIES) await seedAgency(kcToken, adminToken, a);
  console.log('\nDone.');
} catch (err) {
  console.error(`\nSeed failed: ${err.message}`);
  console.error('Is the stack running? (npm run infra:dev, then npm run dev)');
  process.exit(1);
}

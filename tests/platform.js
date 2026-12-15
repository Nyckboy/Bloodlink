const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * Boots the WHOLE platform inside the test process: the gateway + 8 services, each on its own port
 * and with its own SQLite file, talking over real HTTP. Events go through the in-memory bus
 * (same outbox / idempotency code as RabbitMQ), so the tests need no Docker.
 * Must be called before requiring any service.
 */
const BASE = 4100 + (process.pid % 50) * 10;
const NAMES = ['auth', 'donor', 'inventory', 'request', 'matching', 'notification', 'reward', 'audit'];

function configure(name) {
  process.env.NODE_ENV = 'test';
  process.env.BUS_DRIVER = 'memory';
  const dir = path.join(os.tmpdir(), `bloodlink-ms-${name}-${process.pid}`);
  fs.rmSync(dir, { recursive: true, force: true });
  process.env.DATA_DIR = dir;
  NAMES.forEach((n, i) => { process.env[`${n.toUpperCase()}_URL`] = `http://127.0.0.1:${BASE + 1 + i}`; });
  return dir;
}

async function startPlatform(name) {
  const dataDir = configure(name);
  const services = Object.fromEntries(NAMES.map(n => [n, require(`../services/${n}-service/src/server`)]));
  const gateway = require('../services/api-gateway/src/server');
  // Owners of the demo data first, read models last (they rebuild from the owners).
  for (const n of ['auth', 'inventory', 'donor', 'request', 'notification', 'audit', 'matching', 'reward']) {
    await services[n].start({ port: BASE + 1 + NAMES.indexOf(n) });
  }
  await services.matching.bootstrapping;
  await services.reward.bootstrapping;
  const { memoryHub } = require('@bloodlink/shared');
  await memoryHub().idle();

  return {
    services,
    gateway: gateway.app,
    idle: () => memoryHub().idle(),
    async stop() {
      for (const s of Object.values(services)) await s.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  };
}

async function login(request, app, email) {
  const res = await request(app).post('/api/auth/login').send({ email, password: 'BloodLink2026!' });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.token;
}

const inHours = h => new Date(Date.now() + h * 3600 * 1000).toISOString();

module.exports = { startPlatform, login, inHours };

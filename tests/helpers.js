const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * Each test file gets its own throw-away SQLite file, created and seeded like a fresh install.
 * Must be called BEFORE requiring anything from src/ (db.js reads BL_DB_PATH at load time).
 */
function useTestDatabase(name) {
  const file = path.join(os.tmpdir(), `bloodlink-test-${name}-${process.pid}.db`);
  try { fs.unlinkSync(file); } catch { /* not there yet */ }
  process.env.BL_DB_PATH = file;
  process.env.NODE_ENV = 'test';
  return file;
}

async function login(request, app, email) {
  const res = await request(app).post('/api/auth/login').send({ email, password: 'BloodLink2026!' });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.token;
}

function inHours(h) {
  return new Date(Date.now() + h * 3600 * 1000).toISOString();
}

module.exports = { useTestDatabase, login, inHours };

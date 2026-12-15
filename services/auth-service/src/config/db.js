const bcrypt = require('bcryptjs');

/**
 * auth-service database (auth.db): accounts and credentials ONLY.
 * The donor's medical profile lives in donor-service, the centers in inventory-service.
 */
const makeReferralCode = id => `BL${String(id).padStart(5, '0')}`;

async function schema(ctx) {
  await ctx.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nom TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      telephone TEXT,
      password TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'DONOR',
      ville TEXT,
      cndp_accepted INTEGER DEFAULT 0,
      center_id INTEGER,
      center_name TEXT,
      center_verified INTEGER DEFAULT 0,
      referral_code TEXT UNIQUE,
      referred_by INTEGER,
      reset_token TEXT,
      reset_expires INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role, center_id);
  `);
}

// Same demo world in every service: ids are fixed so that the data of each service lines up.
const DEMO_USERS = [
  [1, 'Youssef El Amrani', 'donneur@bloodlink.ma', '+212 6 61 23 45 67', 'DONOR', 'Rabat', null, null, 1],
  [2, 'Salma Benali', 'salma@bloodlink.ma', '+212 6 62 33 44 55', 'DONOR', 'Rabat', null, null, 1],
  [3, 'Omar Chraibi', 'omar@bloodlink.ma', '+212 6 63 44 55 66', 'DONOR', 'Rabat', null, null, 1],
  [4, 'Dr. Nadia Bennani', 'centre@bloodlink.ma', '+212 5 37 77 10 20', 'CENTER_AGENT', 'Rabat', 1, 'CRTS Rabat-Salé-Kénitra', 1],
  [5, 'Admin National CNTS', 'admin@bloodlink.ma', '+212 5 37 00 00 00', 'ADMIN', 'Rabat', null, null, 1]
];

async function seed(ctx) {
  const count = await ctx.get('SELECT COUNT(*) AS n FROM users');
  if (count.n > 0) return;
  const hash = await bcrypt.hash('BloodLink2026!', 10);
  for (const [id, nom, email, tel, role, ville, centerId, centerName, verified] of DEMO_USERS) {
    await ctx.run(
      `INSERT INTO users (id, nom, email, telephone, password, role, ville, cndp_accepted, center_id, center_name, center_verified, referral_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      [id, nom, email, tel, hash, role, ville, centerId, centerName, verified, makeReferralCode(id)]
    );
  }
}

module.exports = { schema, seed, makeReferralCode };

/**
 * donor-service database (donor.db): medical profile, donation history, appointments.
 * Center names are copied at write time (denormalized snapshot): reading a donor's
 * history never needs inventory-service.
 */
async function schema(ctx) {
  await ctx.exec(`
    CREATE TABLE IF NOT EXISTS donors (
      user_id INTEGER PRIMARY KEY,
      nom TEXT NOT NULL,
      telephone TEXT,
      groupe_sanguin TEXT NOT NULL,
      date_naissance TEXT,
      sexe TEXT,
      poids REAL,
      ville TEXT,
      adresse TEXT,
      latitude REAL,
      longitude REAL,
      rayon_alerte_km INTEGER DEFAULT 10,
      disponible INTEGER DEFAULT 1,
      dernier_don TEXT,
      referral_code TEXT,
      precheck_at TEXT,
      precheck_result TEXT,
      precheck_flags TEXT,
      share_prefs TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_donors_code ON donors(referral_code);
    CREATE TABLE IF NOT EXISTS donations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      donor_id INTEGER NOT NULL,
      center_id INTEGER NOT NULL,
      center_name TEXT,
      center_ville TEXT,
      request_id INTEGER,
      community_request_id INTEGER,
      community_patient TEXT,
      date_don TEXT NOT NULL,
      volume_ml INTEGER DEFAULT 450,
      groupe_sanguin TEXT,
      statut TEXT DEFAULT 'CONFIRMED',
      dispatched_to TEXT,
      dispatched_at TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_donations_donor ON donations(donor_id, date_don);
    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      donor_id INTEGER NOT NULL,
      center_id INTEGER NOT NULL,
      center_name TEXT,
      center_address TEXT,
      center_ville TEXT,
      slot_date TEXT NOT NULL,
      slot_time TEXT NOT NULL,
      statut TEXT DEFAULT 'BOOKED',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_appointments_center ON appointments(center_id, slot_date, statut);
    CREATE TABLE IF NOT EXISTS job_log (
      job_key TEXT PRIMARY KEY,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

const RABAT = ['CRTS Rabat-Salé-Kénitra', 'Rabat'];

async function seed(ctx, { publishProjection }) {
  const count = await ctx.get('SELECT COUNT(*) AS n FROM donors');
  if (count.n > 0) return;
  const donors = [
    [1, 'Youssef El Amrani', '+212 6 61 23 45 67', 'O-', '1996-04-12', 'M', 72, 'Rabat', 'Agdal, Rabat', 10, '2026-08-30', 'BL00001'],
    [2, 'Salma Benali', '+212 6 62 33 44 55', 'O-', '1998-09-20', 'F', 61, 'Rabat', 'Hassan, Rabat', 10, '2026-06-15', 'BL00002'],
    [3, 'Omar Chraibi', '+212 6 63 44 55 66', 'B-', '1993-02-11', 'M', 76, 'Rabat', 'Hay Riad, Rabat', 20, '2026-07-01', 'BL00003']
  ];
  for (const d of donors) {
    await ctx.run(
      `INSERT INTO donors (user_id, nom, telephone, groupe_sanguin, date_naissance, sexe, poids, ville, adresse, rayon_alerte_km, disponible, dernier_don, referral_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      d
    );
  }
  for (const date of ['2026-08-30', '2026-05-14', '2026-02-02']) {
    await ctx.run(
      `INSERT INTO donations (donor_id, center_id, center_name, center_ville, date_don, volume_ml, groupe_sanguin, statut)
       VALUES (1, 1, ?, ?, ?, 450, 'O-', 'CONFIRMED')`,
      [...RABAT, date]
    );
  }
  // Demo "where did my blood go?" (F-01): Youssef's oldest donation was dispatched
  await ctx.run(`UPDATE donations SET dispatched_to = 'CHU Ibn Sina — Rabat', dispatched_at = '2026-02-20' WHERE donor_id = 1 AND date_don = '2026-02-02'`);
  // Tell the other services (matching, reward) about the seeded donors.
  for (const d of donors) await publishProjection(d[0]);
}

module.exports = { schema, seed };

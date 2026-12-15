const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const bcrypt = require('bcryptjs');

const dbPath = process.env.BL_DB_PATH || path.resolve(__dirname, '../../bloodlink.db');
const db = new sqlite3.Database(dbPath);

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

async function logAudit(actorName, actorRole, action, details) {
  try {
    await run(
      `INSERT INTO audit_logs (actor_name, actor_role, action, details) VALUES (?, ?, ?, ?)`,
      [actorName || 'System', actorRole || 'SYSTEM', action, details]
    );
  } catch (err) {
    console.error('Audit log error:', err);
  }
}

async function addColumnIfMissing(table, column, definition) {
  const cols = await all(`PRAGMA table_info(${table})`);
  if (!cols.some(c => c.name === column)) {
    await run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function makeReferralCode(id) {
  return `BL${String(id).padStart(5, '0')}`;
}

async function initDB() {
  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nom TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      telephone TEXT,
      password TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'DONOR',
      groupe_sanguin TEXT,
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
      cndp_accepted INTEGER DEFAULT 1,
      center_id INTEGER,
      center_name TEXT,
      center_verified INTEGER DEFAULT 0,
      reset_token TEXT,
      reset_expires INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS blood_centers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      ville TEXT NOT NULL,
      address TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      rejection_reason TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS blood_stocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      center_id INTEGER NOT NULL,
      groupe_sanguin TEXT NOT NULL,
      unites INTEGER NOT NULL DEFAULT 0,
      seuil_min INTEGER NOT NULL DEFAULT 15,
      target_7d INTEGER NOT NULL DEFAULT 40,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (center_id) REFERENCES blood_centers(id)
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS urgent_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      center_id INTEGER NOT NULL,
      groupe_sanguin TEXT NOT NULL,
      unites_demandees INTEGER NOT NULL DEFAULT 1,
      urgence TEXT NOT NULL DEFAULT 'High',
      date_limite TEXT NOT NULL,
      notified_count INTEGER NOT NULL DEFAULT 0,
      statut TEXT NOT NULL DEFAULT 'OUVERTE',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (center_id) REFERENCES blood_centers(id)
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS request_responses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      donor_id INTEGER NOT NULL,
      statut TEXT NOT NULL DEFAULT 'ACCEPTED',
      distance_km REAL DEFAULT 3.2,
      responded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (request_id) REFERENCES urgent_requests(id),
      FOREIGN KEY (donor_id) REFERENCES users(id)
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS donations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      donor_id INTEGER NOT NULL,
      center_id INTEGER NOT NULL,
      request_id INTEGER,
      date_don TEXT NOT NULL,
      volume_ml INTEGER DEFAULT 450,
      groupe_sanguin TEXT NOT NULL,
      statut TEXT NOT NULL DEFAULT 'CONFIRMED',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (donor_id) REFERENCES users(id),
      FOREIGN KEY (center_id) REFERENCES blood_centers(id)
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // ---------------------------------------------------------------------
  // Community (peer-to-peer) blood requests
  // Any authenticated user (DONOR, CENTER_AGENT, ADMIN) can publish one for
  // a patient: no center verification, everybody is on the same level.
  // ---------------------------------------------------------------------
  await run(`
    CREATE TABLE IF NOT EXISTS community_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      requester_id INTEGER NOT NULL,
      patient_name TEXT NOT NULL,
      relation TEXT NOT NULL DEFAULT 'SELF',
      groupe_sanguin TEXT NOT NULL,
      unites_demandees INTEGER NOT NULL DEFAULT 1,
      urgence TEXT NOT NULL DEFAULT 'High',
      hospital_name TEXT NOT NULL,
      ville TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      contact_phone TEXT NOT NULL,
      date_limite TEXT NOT NULL,
      notes TEXT,
      notified_count INTEGER NOT NULL DEFAULT 0,
      statut TEXT NOT NULL DEFAULT 'OUVERTE',
      closed_reason TEXT,
      report_count INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (requester_id) REFERENCES users(id)
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS community_responses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      donor_id INTEGER NOT NULL,
      statut TEXT NOT NULL DEFAULT 'ACCEPTED',
      responded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (request_id, donor_id),
      FOREIGN KEY (request_id) REFERENCES community_requests(id),
      FOREIGN KEY (donor_id) REFERENCES users(id)
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS community_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      reporter_id INTEGER NOT NULL,
      reason TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (request_id, reporter_id)
    )
  `);

  // ---------------------------------------------------------------------
  // v2 additions (medical compliance, notifications, appointments, sharing)
  // ---------------------------------------------------------------------
  await addColumnIfMissing('users', 'referral_code', 'TEXT');
  await addColumnIfMissing('users', 'referred_by', 'INTEGER');
  await addColumnIfMissing('users', 'precheck_at', 'TEXT');
  await addColumnIfMissing('users', 'precheck_result', 'TEXT');
  await addColumnIfMissing('users', 'precheck_flags', 'TEXT');
  await addColumnIfMissing('users', 'share_prefs', "TEXT DEFAULT '{}'");
  await addColumnIfMissing('blood_centers', 'phone', 'TEXT');
  await addColumnIfMissing('blood_centers', 'opening_hours', "TEXT DEFAULT '09:00-16:00'");
  await addColumnIfMissing('donations', 'dispatched_to', 'TEXT');
  await addColumnIfMissing('donations', 'dispatched_at', 'TEXT');
  await addColumnIfMissing('donations', 'community_request_id', 'INTEGER');
  await addColumnIfMissing('community_requests', 'center_id', 'INTEGER');
  // Trust without paid SMS: the receiving center confirms the patient is really treated there
  await addColumnIfMissing('community_requests', 'verified_at', 'DATETIME');
  await addColumnIfMissing('community_requests', 'verified_by', 'TEXT');

  // In-app notifications (Notification entity of the cahier §8). dedupe_key keeps consumers idempotent.
  await run(`
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT,
      link TEXT,
      dedupe_key TEXT UNIQUE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      read_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  // Donation appointments (F-02)
  await run(`
    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      donor_id INTEGER NOT NULL,
      center_id INTEGER NOT NULL,
      slot_date TEXT NOT NULL,
      slot_time TEXT NOT NULL,
      statut TEXT NOT NULL DEFAULT 'BOOKED',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (donor_id) REFERENCES users(id),
      FOREIGN KEY (center_id) REFERENCES blood_centers(id)
    )
  `);

  // Every stock change, used by the shortage forecast (services/forecast.js)
  await run(`
    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      center_id INTEGER NOT NULL,
      groupe_sanguin TEXT NOT NULL,
      delta INTEGER NOT NULL,
      reason TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (center_id) REFERENCES blood_centers(id)
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_movements_center ON stock_movements (center_id, groupe_sanguin, created_at)`);

  // Free web push (VAPID, no Firebase): one row per browser that accepted notifications
  await run(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  // Small key/value store (VAPID keys generated once, kept across restarts)
  await run(`CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);

  const userCount = await get('SELECT COUNT(*) as count FROM users');
  if (userCount.count === 0) {
    const hash = await bcrypt.hash('BloodLink2026!', 10);

    // 1. Seed Centers (Verified + Pending for Admin Queue)
    const c1 = await run(
      `INSERT INTO blood_centers (name, ville, address, latitude, longitude, status) VALUES (?, ?, ?, ?, ?, ?)`,
      ['CRTS Rabat-Salé-Kénitra', 'Rabat', 'Av. Mfeddel Cherkaoui, Rabat', 33.9716, -6.8498, 'VERIFIED']
    );
    const c2 = await run(
      `INSERT INTO blood_centers (name, ville, address, latitude, longitude, status) VALUES (?, ?, ?, ?, ?, ?)`,
      ['CRTS Casablanca-Settat', 'Casablanca', 'Rue Tarik Ibn Ziad, Casablanca', 33.5731, -7.5898, 'VERIFIED']
    );
    await run(
      `INSERT INTO blood_centers (name, ville, address, latitude, longitude, status) VALUES (?, ?, ?, ?, ?, ?)`,
      ['CHU Mohammed VI — Marrakech', 'Marrakech', 'BP 2360, Av. Ibn Sina, Marrakech', 31.6295, -7.9811, 'PENDING']
    );
    await run(
      `INSERT INTO blood_centers (name, ville, address, latitude, longitude, status) VALUES (?, ?, ?, ?, ?, ?)`,
      ['CRTS Tanger-Tétouan-Al Hoceïma', 'Tanger', 'Route de Rabat, Km 4, Tanger', 35.7595, -5.8340, 'PENDING']
    );
    await run(
      `INSERT INTO blood_centers (name, ville, address, latitude, longitude, status) VALUES (?, ?, ?, ?, ?, ?)`,
      ['Hôpital Hassan II — Agadir', 'Agadir', 'Av. Hassan II, Agadir 80000', 30.4278, -9.5981, 'PENDING']
    );

    // 2. Seed Users (Donor, Center Agent, Admin, plus matched donors)
    const uDonor = await run(
      `INSERT INTO users (nom, email, telephone, password, role, groupe_sanguin, date_naissance, sexe, poids, ville, adresse, rayon_alerte_km, disponible, dernier_don, cndp_accepted, center_verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['Youssef El Amrani', 'donneur@bloodlink.ma', '+212 6 61 23 45 67', hash, 'DONOR', 'O-', '1996-04-12', 'M', 72, 'Rabat', 'Agdal, Rabat', 10, 1, '2026-08-30', 1, 1]
    );
    const uDonor2 = await run(
      `INSERT INTO users (nom, email, telephone, password, role, groupe_sanguin, date_naissance, sexe, poids, ville, adresse, rayon_alerte_km, disponible, dernier_don, cndp_accepted, center_verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['Salma Benali', 'salma@bloodlink.ma', '+212 6 62 33 44 55', hash, 'DONOR', 'O-', '1998-09-20', 'F', 61, 'Rabat', 'Hassan, Rabat', 10, 1, '2026-06-15', 1, 1]
    );
    const uDonor3 = await run(
      `INSERT INTO users (nom, email, telephone, password, role, groupe_sanguin, date_naissance, sexe, poids, ville, adresse, rayon_alerte_km, disponible, dernier_don, cndp_accepted, center_verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['Omar Chraibi', 'omar@bloodlink.ma', '+212 6 63 44 55 66', hash, 'DONOR', 'B-', '1993-02-11', 'M', 76, 'Rabat', 'Hay Riad, Rabat', 20, 1, '2026-07-01', 1, 1]
    );
    await run(
      `INSERT INTO users (nom, email, telephone, password, role, groupe_sanguin, ville, adresse, cndp_accepted, center_id, center_name, center_verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['Dr. Nadia Bennani', 'centre@bloodlink.ma', '+212 5 37 77 10 20', hash, 'CENTER_AGENT', 'A+', 'Rabat', 'Av. Mfeddel Cherkaoui, Rabat', 1, c1.id, 'CRTS Rabat-Salé-Kénitra', 1]
    );
    await run(
      `INSERT INTO users (nom, email, telephone, password, role, ville, cndp_accepted, center_verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ['Admin National CNTS', 'admin@bloodlink.ma', '+212 5 37 00 00 00', hash, 'ADMIN', 'Rabat', 1, 1]
    );

    // 3. Seed 8 Blood Stocks for CRTS Rabat & CRTS Casablanca
    const stockRabat = [
      ['O-', 7, 15, 25],
      ['B-', 9, 15, 20],
      ['A-', 12, 15, 22],
      ['AB-', 6, 12, 16],
      ['O+', 64, 30, 80],
      ['A+', 52, 25, 65],
      ['B+', 38, 20, 48],
      ['AB+', 19, 15, 26]
    ];
    for (const [grp, unites, seuil, target] of stockRabat) {
      await run(
        `INSERT INTO blood_stocks (center_id, groupe_sanguin, unites, seuil_min, target_7d) VALUES (?, ?, ?, ?, ?)`,
        [c1.id, grp, unites, seuil, target]
      );
    }
    const stockCasa = [
      ['O-', 11, 20, 35],
      ['B-', 14, 15, 25],
      ['A-', 18, 15, 25],
      ['AB-', 10, 10, 18],
      ['O+', 55, 35, 80],
      ['A+', 48, 30, 70],
      ['B+', 30, 20, 45],
      ['AB+', 16, 12, 24]
    ];
    for (const [grp, unites, seuil, target] of stockCasa) {
      await run(
        `INSERT INTO blood_stocks (center_id, groupe_sanguin, unites, seuil_min, target_7d) VALUES (?, ?, ?, ?, ?)`,
        [c2.id, grp, unites, seuil, target]
      );
    }

    // 4. Seed Active Urgent Requests
    const r1 = await run(
      `INSERT INTO urgent_requests (center_id, groupe_sanguin, unites_demandees, urgence, date_limite, notified_count, statut, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [c1.id, 'O-', 5, 'Critical', 'Today, 18:00', 142, 'OUVERTE', 'Emergency trauma reserve replenishment.']
    );
    const r2 = await run(
      `INSERT INTO urgent_requests (center_id, groupe_sanguin, unites_demandees, urgence, date_limite, notified_count, statut, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [c1.id, 'B-', 4, 'Critical', 'Tomorrow, 10:00', 86, 'OUVERTE', 'Scheduled surgical reserve.']
    );
    await run(
      `INSERT INTO urgent_requests (center_id, groupe_sanguin, unites_demandees, urgence, date_limite, notified_count, statut, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [c1.id, 'A-', 4, 'High', 'Dec 04, 14:00', 110, 'OUVERTE', 'Low safety stock threshold reached.']
    );

    // 5. Seed Donor Responses
    await run(
      `INSERT INTO request_responses (request_id, donor_id, statut, distance_km) VALUES (?, ?, ?, ?)`,
      [r1.id, uDonor2.id, 'ACCEPTED', 2.4]
    );
    await run(
      `INSERT INTO request_responses (request_id, donor_id, statut, distance_km) VALUES (?, ?, ?, ?)`,
      [r2.id, uDonor3.id, 'ACCEPTED', 4.1]
    );

    // 6. Seed Past Donations
    await run(
      `INSERT INTO donations (donor_id, center_id, date_don, volume_ml, groupe_sanguin, statut) VALUES (?, ?, ?, ?, ?, ?)`,
      [uDonor.id, c1.id, '2026-08-30', 450, 'O-', 'CONFIRMED']
    );
    await run(
      `INSERT INTO donations (donor_id, center_id, date_don, volume_ml, groupe_sanguin, statut) VALUES (?, ?, ?, ?, ?, ?)`,
      [uDonor.id, c1.id, '2026-05-14', 450, 'O-', 'CONFIRMED']
    );
    await run(
      `INSERT INTO donations (donor_id, center_id, date_don, volume_ml, groupe_sanguin, statut) VALUES (?, ?, ?, ?, ?, ?)`,
      [uDonor.id, c1.id, '2026-02-02', 450, 'O-', 'CONFIRMED']
    );

    // 7. Seed Initial Audit Logs
    await logAudit('Dr. Nadia Bennani', 'CENTER_AGENT', 'REQUEST_CREATED', 'Published Critical O− request (5 units) for CRTS Rabat-Salé-Kénitra');
    await logAudit('Admin National CNTS', 'ADMIN', 'CENTER_VERIFIED', 'Verified CRTS Rabat-Salé-Kénitra and CRTS Casablanca-Settat');
  }

  // Seed community requests (independent of the first seed so existing DBs get demo data too)
  const communityCount = await get('SELECT COUNT(*) as count FROM community_requests');
  if (communityCount.count === 0) {
    const omar = await get(`SELECT id FROM users WHERE email = 'omar@bloodlink.ma'`);
    const salma = await get(`SELECT id FROM users WHERE email = 'salma@bloodlink.ma'`);
    const youssef = await get(`SELECT id FROM users WHERE email = 'donneur@bloodlink.ma'`);
    const rabatCenter = await get(`SELECT id FROM blood_centers WHERE status = 'VERIFIED' ORDER BY id ASC LIMIT 1`);
    if (omar && salma && youssef && rabatCenter) {
      const inHours = h => {
        const d = new Date(Date.now() + h * 3600 * 1000);
        const pad = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      };
      await run(
        `INSERT INTO community_requests (requester_id, patient_name, relation, groupe_sanguin, unites_demandees, urgence,
           hospital_name, ville, latitude, longitude, contact_phone, date_limite, notes, notified_count, statut, center_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OUVERTE', ?)`,
        [omar.id, 'Fatima Chraibi', 'FAMILY', 'O-', 3, 'Critical', 'Hôpital Ibn Sina', 'Rabat', 34.0006, -6.8496,
         '+212 6 63 44 55 66', inHours(10), 'Mother — scheduled surgery, blood bank short on O−.', 2, rabatCenter.id]
      );
      const r2 = await run(
        `INSERT INTO community_requests (requester_id, patient_name, relation, groupe_sanguin, unites_demandees, urgence,
           hospital_name, ville, latitude, longitude, contact_phone, date_limite, notes, notified_count, statut, center_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OUVERTE', ?)`,
        [salma.id, 'Karim Benali', 'FAMILY', 'A+', 2, 'High', 'Clinique Agdal', 'Rabat', 33.9911, -6.8498,
         '+212 6 62 33 44 55', inHours(30), 'Brother — post-accident transfusion.', 3, rabatCenter.id]
      );
      await run(
        `INSERT INTO community_responses (request_id, donor_id, statut) VALUES (?, ?, 'ACCEPTED')`,
        [r2.id, youssef.id] // O- donor answering an A+ need (compatible)
      );
      await logAudit('Salma Benali', 'DONOR', 'COMMUNITY_REQUEST_CREATED', 'Published community A+ request (2 units) at Clinique Agdal, Rabat');
    }
  }

  await backfillV2();
}


async function backfillV2() {
  const noCode = await all(`SELECT id FROM users WHERE referral_code IS NULL`);
  for (const u of noCode) {
    await run(`UPDATE users SET referral_code = ? WHERE id = ?`, [makeReferralCode(u.id), u.id]);
  }
  await run(`UPDATE blood_centers SET opening_hours = '09:00-16:00' WHERE opening_hours IS NULL`);
  await run(`UPDATE blood_centers SET phone = '+212 5 37 77 10 20' WHERE phone IS NULL AND name LIKE 'CRTS Rabat%'`);
  await run(`UPDATE blood_centers SET phone = '+212 5 22 26 34 00' WHERE phone IS NULL AND name LIKE 'CRTS Casablanca%'`);
  // Community requests created before M-02 are linked to the first verified center of their city (or the first one)
  const orphans = await all(`SELECT id, ville FROM community_requests WHERE center_id IS NULL`);
  for (const o of orphans) {
    const c = (await get(`SELECT id FROM blood_centers WHERE status = 'VERIFIED' AND lower(ville) = lower(?) LIMIT 1`, [o.ville]))
      || (await get(`SELECT id FROM blood_centers WHERE status = 'VERIFIED' ORDER BY id LIMIT 1`));
    if (c) await run(`UPDATE community_requests SET center_id = ? WHERE id = ?`, [c.id, o.id]);
  }
  // Demo "where did my blood go?" (F-01): Youssef's oldest donation was dispatched
  const demo = await get(`SELECT d.id FROM donations d JOIN users u ON d.donor_id = u.id
    WHERE u.email = 'donneur@bloodlink.ma' AND d.dispatched_to IS NULL ORDER BY d.date_don ASC LIMIT 1`);
  const anyDispatched = await get(`SELECT COUNT(*) AS c FROM donations WHERE dispatched_to IS NOT NULL`);
  if (demo && anyDispatched.c === 0) {
    await run(`UPDATE donations SET dispatched_to = 'CHU Ibn Sina — Rabat', dispatched_at = '2026-02-20' WHERE id = ?`, [demo.id]);
  }
}

module.exports = {
  makeReferralCode,
  db,
  run,
  get,
  all,
  initDB,
  logAudit
};

const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const bcrypt = require('bcryptjs');

const dbPath = path.resolve(__dirname, '../../bloodlink.db');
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
}

module.exports = {
  db,
  run,
  get,
  all,
  initDB,
  logAudit
};

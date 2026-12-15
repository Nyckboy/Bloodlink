/**
 * request-service database (request.db): urgent requests from centers, community (peer-to-peer)
 * requests, donor answers, reports. Center and donor details are stored as snapshots taken
 * when the request / answer is created, so reads never depend on another service.
 */
async function schema(ctx) {
  await ctx.exec(`
    CREATE TABLE IF NOT EXISTS urgent_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      center_id INTEGER NOT NULL,
      center_name TEXT, center_address TEXT, center_ville TEXT, center_latitude REAL, center_longitude REAL,
      groupe_sanguin TEXT NOT NULL,
      unites_demandees INTEGER DEFAULT 2,
      urgence TEXT DEFAULT 'Critical',
      date_limite TEXT,
      notified_count INTEGER DEFAULT 0,
      statut TEXT DEFAULT 'OUVERTE',
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS request_responses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      donor_id INTEGER NOT NULL,
      donor_name TEXT, donor_group TEXT, donor_phone TEXT, donor_city TEXT,
      statut TEXT NOT NULL,
      distance_km REAL,
      responded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(request_id, donor_id)
    );
    CREATE TABLE IF NOT EXISTS community_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      requester_id INTEGER NOT NULL,
      requester_name TEXT, requester_email TEXT,
      patient_name TEXT NOT NULL,
      relation TEXT DEFAULT 'SELF',
      groupe_sanguin TEXT NOT NULL,
      unites_demandees INTEGER DEFAULT 1,
      urgence TEXT DEFAULT 'High',
      hospital_name TEXT NOT NULL,
      ville TEXT, latitude REAL, longitude REAL,
      contact_phone TEXT,
      date_limite TEXT,
      notes TEXT,
      notified_count INTEGER DEFAULT 0,
      statut TEXT DEFAULT 'OUVERTE',
      closed_reason TEXT,
      report_count INTEGER DEFAULT 0,
      center_id INTEGER,
      center_name TEXT, center_address TEXT, center_ville TEXT, center_phone TEXT, center_hours TEXT,
      center_latitude REAL, center_longitude REAL,
      verified_at DATETIME, verified_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS community_responses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      donor_id INTEGER NOT NULL,
      donor_name TEXT, donor_group TEXT, donor_phone TEXT, donor_city TEXT, donor_code TEXT,
      precheck_result TEXT, precheck_at TEXT,
      statut TEXT NOT NULL,
      responded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(request_id, donor_id)
    );
    CREATE TABLE IF NOT EXISTS community_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      reporter_id INTEGER NOT NULL,
      reason TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(request_id, reporter_id)
    );
  `);
}

const RABAT = ['CRTS Rabat-Salé-Kénitra', 'Av. Mfeddel Cherkaoui, Rabat', 'Rabat', 33.9716, -6.8498];

function inHours(h) {
  const d = new Date(Date.now() + h * 3600 * 1000);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function seed(ctx) {
  const count = await ctx.get('SELECT COUNT(*) AS n FROM urgent_requests');
  if (count.n > 0) return;
  const urgent = [
    [1, 'O-', 5, 'Critical', 'Today, 18:00', 142, 'Emergency trauma reserve replenishment.'],
    [2, 'B-', 4, 'Critical', 'Tomorrow, 10:00', 86, 'Scheduled surgical reserve.'],
    [3, 'A-', 4, 'High', 'Dec 04, 14:00', 110, 'Low safety stock threshold reached.']
  ];
  for (const [id, grp, units, urg, limit, notified, notes] of urgent) {
    await ctx.run(
      `INSERT INTO urgent_requests (id, center_id, center_name, center_address, center_ville, center_latitude, center_longitude,
         groupe_sanguin, unites_demandees, urgence, date_limite, notified_count, statut, notes)
       VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OUVERTE', ?)`,
      [id, ...RABAT, grp, units, urg, limit, notified, notes]
    );
  }
  await ctx.run(`INSERT INTO request_responses (request_id, donor_id, donor_name, donor_group, donor_phone, donor_city, statut, distance_km)
    VALUES (1, 2, 'Salma Benali', 'O-', '+212 6 62 33 44 55', 'Rabat', 'ACCEPTED', 2.4)`);
  await ctx.run(`INSERT INTO request_responses (request_id, donor_id, donor_name, donor_group, donor_phone, donor_city, statut, distance_km)
    VALUES (2, 3, 'Omar Chraibi', 'B-', '+212 6 63 44 55 66', 'Rabat', 'ACCEPTED', 4.1)`);

  const community = [
    [1, 3, 'Omar Chraibi', 'omar@bloodlink.ma', 'Fatima Chraibi', 'FAMILY', 'O-', 3, 'Critical', 'Hôpital Ibn Sina', 34.0006, -6.8496,
      '+212 6 63 44 55 66', inHours(10), 'Mother — scheduled surgery, blood bank short on O−.', 2],
    [2, 2, 'Salma Benali', 'salma@bloodlink.ma', 'Karim Benali', 'FAMILY', 'A+', 2, 'High', 'Clinique Agdal', 33.9911, -6.8498,
      '+212 6 62 33 44 55', inHours(30), 'Brother — post-accident transfusion.', 3]
  ];
  for (const c of community) {
    const [id, requesterId, requesterName, email, patient, relation, grp, units, urg, hospital, lat, lng, phone, limit, notes, notified] = c;
    await ctx.run(
      `INSERT INTO community_requests (id, requester_id, requester_name, requester_email, patient_name, relation, groupe_sanguin,
         unites_demandees, urgence, hospital_name, ville, latitude, longitude, contact_phone, date_limite, notes, notified_count, statut,
         center_id, center_name, center_address, center_ville, center_phone, center_hours, center_latitude, center_longitude)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Rabat', ?, ?, ?, ?, ?, ?, 'OUVERTE', 1, ?, ?, ?, '+212 5 37 77 10 20', '09:00-16:00', ?, ?)`,
      [id, requesterId, requesterName, email, patient, relation, grp, units, urg, hospital, lat, lng, phone, limit, notes, notified, ...RABAT]
    );
  }
  // Youssef (O−) answered Salma's A+ request (compatible)
  await ctx.run(`INSERT INTO community_responses (request_id, donor_id, donor_name, donor_group, donor_phone, donor_city, donor_code, statut)
    VALUES (2, 1, 'Youssef El Amrani', 'O-', '+212 6 61 23 45 67', 'Rabat', 'BL00001', 'ACCEPTED')`);
}

module.exports = { schema, seed, inHours };

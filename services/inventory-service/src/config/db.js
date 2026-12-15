/**
 * inventory-service database (inventory.db): transfusion centers, blood stocks, stock movements.
 */
async function schema(ctx) {
  await ctx.exec(`
    CREATE TABLE IF NOT EXISTS blood_centers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      ville TEXT NOT NULL,
      address TEXT,
      latitude REAL,
      longitude REAL,
      phone TEXT,
      opening_hours TEXT DEFAULT '09:00-16:00',
      status TEXT DEFAULT 'PENDING',
      rejection_reason TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS blood_stocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      center_id INTEGER NOT NULL,
      groupe_sanguin TEXT NOT NULL,
      unites INTEGER DEFAULT 0,
      seuil_min INTEGER DEFAULT 15,
      target_7d INTEGER DEFAULT 35,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(center_id, groupe_sanguin)
    );
    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      center_id INTEGER NOT NULL,
      groupe_sanguin TEXT NOT NULL,
      delta INTEGER NOT NULL,
      reason TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_movements ON stock_movements(center_id, groupe_sanguin, created_at);
    CREATE TABLE IF NOT EXISTS job_log (
      job_key TEXT PRIMARY KEY,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

async function seed(ctx, forecast) {
  const count = await ctx.get('SELECT COUNT(*) AS n FROM blood_centers');
  if (count.n === 0) {
    const centers = [
      [1, 'CRTS Rabat-Salé-Kénitra', 'Rabat', 'Av. Mfeddel Cherkaoui, Rabat', 33.9716, -6.8498, '+212 5 37 77 10 20', 'VERIFIED'],
      [2, 'CRTS Casablanca-Settat', 'Casablanca', 'Rue Tarik Ibn Ziad, Casablanca', 33.5731, -7.5898, '+212 5 22 26 34 00', 'VERIFIED'],
      [3, 'CHU Mohammed VI — Marrakech', 'Marrakech', 'BP 2360, Av. Ibn Sina, Marrakech', 31.6295, -7.9811, null, 'PENDING'],
      [4, 'CRTS Tanger-Tétouan-Al Hoceïma', 'Tanger', 'Route de Rabat, Km 4, Tanger', 35.7595, -5.834, null, 'PENDING'],
      [5, 'Hôpital Hassan II — Agadir', 'Agadir', 'Av. Hassan II, Agadir 80000', 30.4278, -9.5981, null, 'PENDING']
    ];
    for (const c of centers) {
      await ctx.run(
        `INSERT INTO blood_centers (id, name, ville, address, latitude, longitude, phone, opening_hours, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, '09:00-16:00', ?)`,
        c
      );
    }
    const stocks = {
      1: [['O-', 7, 15, 25], ['B-', 9, 15, 20], ['A-', 12, 15, 22], ['AB-', 6, 12, 16], ['O+', 64, 30, 80], ['A+', 52, 25, 65], ['B+', 38, 20, 48], ['AB+', 19, 15, 26]],
      2: [['O-', 11, 20, 35], ['B-', 14, 15, 25], ['A-', 18, 15, 25], ['AB-', 10, 10, 18], ['O+', 55, 35, 80], ['A+', 48, 30, 70], ['B+', 30, 20, 45], ['AB+', 16, 12, 24]]
    };
    for (const [centerId, rows] of Object.entries(stocks)) {
      for (const [grp, unites, seuil, target] of rows) {
        await ctx.run(
          `INSERT INTO blood_stocks (center_id, groupe_sanguin, unites, seuil_min, target_7d) VALUES (?, ?, ?, ?, ?)`,
          [Number(centerId), grp, unites, seuil, target]
        );
      }
    }
  }
  await forecast.seedMovementHistory();
}

module.exports = { schema, seed };

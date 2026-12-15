const { all, run, get } = require('../config/db');
const { findMatchingDonors } = require('./matching');
const { notify } = require('./notify');

/**
 * Stock forecasting — "O− runs out in 4 days".
 *
 * Deliberately simple and explainable (no paid AI service, runs inside SQLite):
 *  - every stock change is written to stock_movements;
 *  - net daily consumption = weighted average of the last 7 days (weight 2) and the last 28 days (weight 1);
 *  - days left = units / net daily consumption.
 * The weighting reacts quickly to a sudden rise (accident, surgery peak) without overreacting to one bad day.
 */

const LOOKBACK_DAYS = 28;
const RECENT_DAYS = 7;
const SHORTAGE_DAYS = 7; // below this, eligible donors are invited to come before the crisis
const WATCH_DAYS = 14;

async function recordMovement(centerId, groupe, delta, reason) {
  if (!delta) return;
  await run(
    `INSERT INTO stock_movements (center_id, groupe_sanguin, delta, reason) VALUES (?, ?, ?, ?)`,
    [centerId, groupe, delta, reason]
  );
}

function classify(daysLeft) {
  if (daysLeft === null) return 'STABLE';
  if (daysLeft < SHORTAGE_DAYS) return 'SHORTAGE_SOON';
  if (daysLeft < WATCH_DAYS) return 'WATCH';
  return 'OK';
}

function addDays(days) {
  const d = new Date(Date.now() + days * 86400000);
  return d.toISOString().split('T')[0];
}

async function forecastCenter(centerId) {
  const stocks = await all(
    `SELECT groupe_sanguin, unites, seuil_min FROM blood_stocks WHERE center_id = ? ORDER BY id ASC`,
    [centerId]
  );
  const rows = await all(
    `SELECT groupe_sanguin,
            SUM(CASE WHEN created_at >= datetime('now', ?) THEN delta ELSE 0 END) AS net_long,
            SUM(CASE WHEN created_at >= datetime('now', ?) THEN delta ELSE 0 END) AS net_recent,
            SUM(CASE WHEN delta < 0 AND created_at >= datetime('now', ?) THEN -delta ELSE 0 END) AS out_long
       FROM stock_movements
      WHERE center_id = ? AND created_at >= datetime('now', ?)
      GROUP BY groupe_sanguin`,
    [`-${LOOKBACK_DAYS} days`, `-${RECENT_DAYS} days`, `-${LOOKBACK_DAYS} days`, centerId, `-${LOOKBACK_DAYS} days`]
  );
  const byType = Object.fromEntries(rows.map(r => [r.groupe_sanguin, r]));

  return stocks.map(s => {
    const r = byType[s.groupe_sanguin] || { net_long: 0, net_recent: 0, out_long: 0 };
    const longRate = -(r.net_long || 0) / LOOKBACK_DAYS; // positive = consumption
    const recentRate = -(r.net_recent || 0) / RECENT_DAYS;
    const dailyNeed = Math.round(((2 * recentRate + longRate) / 3) * 100) / 100;
    const daysLeft = dailyNeed > 0.05 ? Math.max(0, Math.floor(s.unites / dailyNeed)) : null;
    return {
      groupe_sanguin: s.groupe_sanguin,
      unites: s.unites,
      dailyNeed: Math.max(0, dailyNeed),
      dailyUse: Math.round(((r.out_long || 0) / LOOKBACK_DAYS) * 10) / 10,
      daysLeft,
      emptyOn: daysLeft !== null ? addDays(daysLeft) : null,
      status: classify(daysLeft)
    };
  });
}

/**
 * Proactive call (scheduler): when a blood type is expected to run out within 7 days,
 * eligible compatible donors near the center are invited to book a slot — before it becomes an emergency.
 * At most one invitation per donor, per center and blood type, per week (dedupe key).
 */
async function runShortageAlerts() {
  const centers = await all(`SELECT * FROM blood_centers WHERE status = 'VERIFIED'`);
  const week = Math.floor(Date.now() / (7 * 86400000));
  let invited = 0;
  const shortages = [];

  for (const c of centers) {
    const forecast = await forecastCenter(c.id);
    for (const f of forecast.filter(x => x.status === 'SHORTAGE_SOON')) {
      shortages.push({ center_id: c.id, center: c.name, ...f });
      // Only the exact type: a shortage of O− is not solved by O+ donors.
      const donors = await findMatchingDonors({
        groupe_sanguin: f.groupe_sanguin,
        ville: c.ville,
        latitude: c.latitude,
        longitude: c.longitude
      });
      for (const d of donors.filter(x => x.groupe_sanguin === f.groupe_sanguin)) {
        const created = await notify(d.id, {
          type: 'SHORTAGE_FORECAST',
          title: `${f.groupe_sanguin} will run short in ${f.daysLeft} day(s) at ${c.name}`,
          body: 'You are eligible: book a slot this week and help before it becomes an emergency.',
          link: '#donorAppointmentsSection',
          dedupeKey: `forecast-${c.id}-${f.groupe_sanguin}-${week}-${d.id}`
        });
        if (created) invited++;
      }
      const agents = await all(`SELECT id FROM users WHERE role = 'CENTER_AGENT' AND center_id = ?`, [c.id]);
      for (const a of agents) {
        await notify(a.id, {
          type: 'SHORTAGE_FORECAST',
          title: `Forecast: ${f.groupe_sanguin} empty around ${f.emptyOn}`,
          body: `About ${f.dailyNeed} bag(s)/day net use, ${f.unites} in stock. Eligible donors were invited to book.`,
          link: '#centerStockGrid',
          dedupeKey: `forecast-agent-${c.id}-${f.groupe_sanguin}-${week}-${a.id}`
        });
      }
    }
  }
  return { shortages, invited };
}

/**
 * Demo history: 28 days of realistic daily movements (deterministic, so the demo is reproducible).
 * Rare negative types (O−, B−) are consumed faster than they are collected.
 */
async function seedMovementHistory() {
  const existing = await get(`SELECT COUNT(*) AS n FROM stock_movements`);
  if (existing.n > 0) return;
  const stocks = await all(`SELECT center_id, groupe_sanguin FROM blood_stocks`);
  const outPerDay = { 'O-': 2.8, 'B-': 1.1, 'A-': 1.0, 'AB-': 0.4, 'O+': 4, 'A+': 3.2, 'B+': 1.8, 'AB+': 0.8 };
  const inPerDay = { 'O-': 1.0, 'B-': 0.6, 'A-': 0.9, 'AB-': 0.3, 'O+': 3.9, 'A+': 3.2, 'B+': 1.8, 'AB+': 0.8 };
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const s of stocks) {
    for (let day = LOOKBACK_DAYS; day >= 1; day--) {
      const out = Math.round(outPerDay[s.groupe_sanguin] * (0.6 + rand() * 0.8));
      const inn = Math.round(inPerDay[s.groupe_sanguin] * (0.6 + rand() * 0.8));
      const at = `datetime('now', '-${day} days')`;
      if (out) await run(`INSERT INTO stock_movements (center_id, groupe_sanguin, delta, reason, created_at) VALUES (?, ?, ?, 'OUT', ${at})`, [s.center_id, s.groupe_sanguin, -out]);
      if (inn) await run(`INSERT INTO stock_movements (center_id, groupe_sanguin, delta, reason, created_at) VALUES (?, ?, ?, 'DONATION', ${at})`, [s.center_id, s.groupe_sanguin, inn]);
    }
  }
}

module.exports = { recordMovement, forecastCenter, runShortageAlerts, seedMovementHistory, SHORTAGE_DAYS, WATCH_DAYS };

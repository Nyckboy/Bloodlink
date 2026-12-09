const { get, run, all, logAudit } = require('../config/db');
const { BLOOD_TYPES, CAN_RECEIVE_FROM, evaluateEligibility } = require('../utils/eligibility');

function computeStockStatus(unites, seuil_min) {
  if (unites <= Math.floor(seuil_min * 0.6)) return 'Critical';
  if (unites <= seuil_min) return 'Low';
  return 'Healthy';
}

function computeBadges(donationsCount, bloodType, hasRapidResponse) {
  return [
    {
      id: 'first_drop',
      title: 'First Drop',
      desc: 'Completed your first verified blood donation',
      icon: 'water_drop',
      earned: donationsCount >= 1
    },
    {
      id: 'rapid_responder',
      title: 'Rapid Responder',
      desc: 'Accepted an urgent blood alert within 30 minutes',
      icon: 'bolt',
      earned: hasRapidResponse || donationsCount >= 2
    },
    {
      id: 'rare_hero',
      title: 'Rare Type Hero',
      desc: 'Universal or Rh-negative donor supporting critical reserves',
      icon: 'shield',
      earned: ['O-', 'B-', 'A-', 'AB-'].includes(bloodType) && donationsCount >= 1
    },
    {
      id: 'five_times',
      title: '5x Lifesaver',
      desc: 'Complete 5 verified blood donations',
      icon: 'workspace_premium',
      earned: donationsCount >= 5,
      progress: `${Math.min(donationsCount, 5)}/5`
    }
  ];
}

// =========================================================================
// PUBLIC LANDING PAGE LIVE DATA
// =========================================================================

async function getPublicOverview(req, res) {
  try {
    const mainCenter = await get(`SELECT id, name, ville FROM blood_centers WHERE status = 'VERIFIED' ORDER BY id ASC LIMIT 1`);
    const stocks = mainCenter
      ? await all(`SELECT groupe_sanguin, unites, seuil_min, target_7d FROM blood_stocks WHERE center_id = ?`, [mainCenter.id])
      : [];

    const openReqs = await all(`SELECT id, groupe_sanguin, unites_demandees, notified_count FROM urgent_requests WHERE center_id = ? AND statut = 'OUVERTE'`, [mainCenter?.id || 1]);
    const dispatchByType = {};

    for (const s of stocks) {
      const compatible = CAN_RECEIVE_FROM[s.groupe_sanguin] || [s.groupe_sanguin];
      const placeholders = compatible.map(() => '?').join(',');
      const donorCountRow = await get(
        `SELECT COUNT(*) as count FROM users WHERE role = 'DONOR' AND disponible = 1 AND groupe_sanguin IN (${placeholders})`,
        compatible
      );
      const reqMatch = openReqs.find(r => r.groupe_sanguin === s.groupe_sanguin);
      let acceptedCount = 0;
      if (reqMatch) {
        const respRow = await get(
          `SELECT COUNT(*) as count FROM request_responses WHERE request_id = ? AND statut IN ('ACCEPTED', 'CONFIRMED')`,
          [reqMatch.id]
        );
        acceptedCount = respRow.count;
      }

      dispatchByType[s.groupe_sanguin] = {
        groupe_sanguin: s.groupe_sanguin,
        unites: s.unites,
        seuil_min: s.seuil_min,
        target_7d: s.target_7d,
        status: computeStockStatus(s.unites, s.seuil_min),
        compatibleDonorsCount: donorCountRow.count,
        notifiedCount: reqMatch ? reqMatch.notified_count : donorCountRow.count,
        acceptedUnits: acceptedCount,
        neededUnits: reqMatch ? reqMatch.unites_demandees : 0
      };
    }

    const totalDonors = await get(`SELECT COUNT(*) as count FROM users WHERE role = 'DONOR'`);
    const verifiedCenters = await get(`SELECT COUNT(*) as count FROM blood_centers WHERE status = 'VERIFIED'`);

    return res.json({
      success: true,
      centerName: mainCenter?.name || 'CRTS Rabat-Salé-Kénitra',
      totalDonors: totalDonors.count,
      verifiedCenters: verifiedCenters.count,
      dispatchByType
    });
  } catch (err) {
    console.error('getPublicOverview error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load public metrics.' });
  }
}

// =========================================================================
// CENTER AGENT ENDPOINTS
// =========================================================================

async function getCenterOverview(req, res) {
  try {
    const centerId = req.user.center_id || 1;
    const center = await get('SELECT * FROM blood_centers WHERE id = ?', [centerId]);

    const stocksRaw = await all(
      'SELECT * FROM blood_stocks WHERE center_id = ? ORDER BY id ASC',
      [centerId]
    );
    const stocks = stocksRaw.map(s => ({
      ...s,
      status: computeStockStatus(s.unites, s.seuil_min)
    }));

    const requestsRaw = await all(
      `SELECT * FROM urgent_requests WHERE center_id = ? ORDER BY CASE statut WHEN 'OUVERTE' THEN 1 ELSE 2 END, created_at DESC`,
      [centerId]
    );

    const requests = [];
    for (const r of requestsRaw) {
      const acceptedRows = await all(
        `SELECT rr.id as response_id, rr.statut, rr.distance_km, rr.responded_at,
                u.id as donor_id, u.nom, u.groupe_sanguin, u.telephone, u.ville
         FROM request_responses rr
         JOIN users u ON rr.donor_id = u.id
         WHERE rr.request_id = ? AND rr.statut IN ('ACCEPTED', 'CONFIRMED', 'INELIGIBLE')
         ORDER BY rr.responded_at DESC`,
        [r.id]
      );
      const acceptedCount = acceptedRows.filter(x => x.statut === 'ACCEPTED' || x.statut === 'CONFIRMED').length;
      const confirmedCount = acceptedRows.filter(x => x.statut === 'CONFIRMED').length;

      requests.push({
        ...r,
        acceptedCount,
        confirmedCount,
        donors: acceptedRows
      });
    }

    const recentDonations = await all(
      `SELECT d.*, u.nom as donor_name
       FROM donations d
       JOIN users u ON d.donor_id = u.id
       WHERE d.center_id = ?
       ORDER BY d.created_at DESC
       LIMIT 15`,
      [centerId]
    );

    const notifications = await all(
      `SELECT rr.id, rr.statut, rr.distance_km, rr.responded_at, u.nom as donor_name, ur.groupe_sanguin
       FROM request_responses rr
       JOIN urgent_requests ur ON rr.request_id = ur.id
       JOIN users u ON rr.donor_id = u.id
       WHERE ur.center_id = ?
       ORDER BY rr.responded_at DESC
       LIMIT 8`,
      [centerId]
    );

    return res.json({
      success: true,
      center,
      stocks,
      requests,
      recentDonations,
      notifications
    });
  } catch (err) {
    console.error('getCenterOverview error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load center workspace.' });
  }
}

// UC2: Manage center stock (entry or exit of blood bags)
async function adjustCenterStock(req, res) {
  try {
    const centerId = req.user.center_id || 1;
    const { groupe_sanguin, delta } = req.body;
    const change = parseInt(delta, 10);

    if (!groupe_sanguin || !BLOOD_TYPES.includes(groupe_sanguin.toUpperCase()) || Number.isNaN(change) || change === 0) {
      return res.status(400).json({ success: false, message: 'Valid blood type and non-zero quantity adjustment are required.' });
    }

    const stock = await get(
      `SELECT * FROM blood_stocks WHERE center_id = ? AND groupe_sanguin = ?`,
      [centerId, groupe_sanguin.toUpperCase()]
    );

    if (!stock) {
      return res.status(404).json({ success: false, message: 'Stock record not found for this center.' });
    }

    const newUnits = stock.unites + change;
    // UC2 2a: Sortie supérieure au stock disponible -> refus
    if (newUnits < 0) {
      return res.status(400).json({
        success: false,
        message: `Operation refused (UC2 2a): Cannot remove ${Math.abs(change)} bag(s) when only ${stock.unites} are available.`
      });
    }

    await run(
      `UPDATE blood_stocks SET unites = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [newUnits, stock.id]
    );

    const status = computeStockStatus(newUnits, stock.seuil_min);
    const belowThreshold = newUnits <= stock.seuil_min;

    await logAudit(
      req.user.nom,
      req.user.role,
      'STOCK_UPDATED',
      `${groupe_sanguin.toUpperCase()} adjusted by ${change > 0 ? '+' + change : change} -> ${newUnits} bags (${status})`
    );

    return res.json({
      success: true,
      groupe_sanguin: groupe_sanguin.toUpperCase(),
      unites: newUnits,
      seuil_min: stock.seuil_min,
      status,
      belowThreshold,
      message: belowThreshold
        ? `Stock updated to ${newUnits} bags (${status}). Stock is below threshold—pre-filled urgent request recommended (UC2 3a).`
        : `Stock updated to ${newUnits} bags (${status}).`
    });
  } catch (err) {
    console.error('adjustCenterStock error:', err);
    return res.status(500).json({ success: false, message: 'Failed to update blood stock.' });
  }
}

async function createUrgentRequest(req, res) {
  try {
    const centerId = req.user.center_id || 1;
    const center = await get('SELECT * FROM blood_centers WHERE id = ?', [centerId]);

    if (req.user.role === 'CENTER_AGENT' && (!center || center.status !== 'VERIFIED')) {
      return res.status(403).json({
        success: false,
        message: 'Your center is pending National Admin verification (UC6) before publishing alerts.'
      });
    }

    const { groupe_sanguin, unites_demandees = 2, urgence = 'Critical', date_limite = 'Today, 18:00', notes = '' } = req.body;

    if (!groupe_sanguin || !BLOOD_TYPES.includes(groupe_sanguin.toUpperCase())) {
      return res.status(400).json({ success: false, message: 'Valid blood type is required.' });
    }

    const compatibleTypes = CAN_RECEIVE_FROM[groupe_sanguin.toUpperCase()] || [groupe_sanguin.toUpperCase()];
    const placeholders = compatibleTypes.map(() => '?').join(',');
    const matchingDonors = await get(
      `SELECT COUNT(*) as count FROM users WHERE role = 'DONOR' AND disponible = 1 AND groupe_sanguin IN (${placeholders})`,
      compatibleTypes
    );

    const notifiedCount = Math.max(matchingDonors.count, 1);

    const result = await run(
      `INSERT INTO urgent_requests (center_id, groupe_sanguin, unites_demandees, urgence, date_limite, notified_count, statut, notes)
       VALUES (?, ?, ?, ?, ?, ?, 'OUVERTE', ?)`,
      [centerId, groupe_sanguin.toUpperCase(), parseInt(unites_demandees, 10) || 2, urgence, date_limite, notifiedCount, notes]
    );

    await logAudit(
      req.user.nom,
      req.user.role,
      'REQUEST_CREATED',
      `Published ${urgence} ${groupe_sanguin.toUpperCase()} request (${unites_demandees} units) for ${center?.name || 'Center'}`
    );

    const created = await get('SELECT * FROM urgent_requests WHERE id = ?', [result.id]);
    return res.status(201).json({
      success: true,
      message: `Urgent request published. ${notifiedCount} eligible compatible donor(s) in database notified.`,
      request: created
    });
  } catch (err) {
    console.error('createUrgentRequest error:', err);
    return res.status(500).json({ success: false, message: 'Failed to publish urgent request.' });
  }
}

async function confirmDonorResponse(req, res) {
  try {
    const { responseId } = req.params;
    const resp = await get(
      `SELECT rr.*, ur.center_id, ur.groupe_sanguin as req_blood, ur.unites_demandees, u.nom as donor_name
       FROM request_responses rr
       JOIN urgent_requests ur ON rr.request_id = ur.id
       JOIN users u ON rr.donor_id = u.id
       WHERE rr.id = ?`,
      [responseId]
    );

    if (!resp) {
      return res.status(404).json({ success: false, message: 'Donor response not found.' });
    }

    if (resp.statut === 'CONFIRMED') {
      return res.status(400).json({ success: false, message: 'Donation already confirmed.' });
    }

    const todayStr = new Date().toISOString().split('T')[0];

    await run(`UPDATE request_responses SET statut = 'CONFIRMED' WHERE id = ?`, [responseId]);
    await run(
      `INSERT INTO donations (donor_id, center_id, request_id, date_don, volume_ml, groupe_sanguin, statut)
       VALUES (?, ?, ?, ?, 450, ?, 'CONFIRMED')`,
      [resp.donor_id, resp.center_id, resp.request_id, todayStr, resp.req_blood]
    );
    await run(`UPDATE users SET dernier_don = ? WHERE id = ?`, [todayStr, resp.donor_id]);
    await run(
      `UPDATE blood_stocks SET unites = unites + 1, updated_at = CURRENT_TIMESTAMP
       WHERE center_id = ? AND groupe_sanguin = ?`,
      [resp.center_id, resp.req_blood]
    );

    const confirmedCountRow = await get(
      `SELECT COUNT(*) as count FROM request_responses WHERE request_id = ? AND statut = 'CONFIRMED'`,
      [resp.request_id]
    );
    if (confirmedCountRow.count >= resp.unites_demandees) {
      await run(`UPDATE urgent_requests SET statut = 'COUVERTE' WHERE id = ?`, [resp.request_id]);
    }

    await logAudit(
      req.user.nom,
      req.user.role,
      'DONATION_CONFIRMED',
      `Confirmed ${resp.req_blood} donation from ${resp.donor_name}; center stock incremented`
    );

    return res.json({
      success: true,
      message: 'Donation confirmed. Center stock incremented and donor eligibility updated.'
    });
  } catch (err) {
    console.error('confirmDonorResponse error:', err);
    return res.status(500).json({ success: false, message: 'Failed to confirm donation.' });
  }
}

async function markIneligibleOnSite(req, res) {
  try {
    const { responseId } = req.params;
    const resp = await get(
      `SELECT rr.*, u.nom as donor_name FROM request_responses rr JOIN users u ON rr.donor_id = u.id WHERE rr.id = ?`,
      [responseId]
    );
    if (!resp) {
      return res.status(404).json({ success: false, message: 'Donor response not found.' });
    }

    await run(`UPDATE request_responses SET statut = 'INELIGIBLE' WHERE id = ?`, [responseId]);
    await logAudit(req.user.nom, req.user.role, 'DONOR_INELIGIBLE_ON_SITE', `Marked ${resp.donor_name} as Not Eligible on Site (UC5 2a)`);

    return res.json({
      success: true,
      message: 'Marked as Not Eligible on Site. Stock and donation history unchanged (UC5 2a).'
    });
  } catch (err) {
    console.error('markIneligibleOnSite error:', err);
    return res.status(500).json({ success: false, message: 'Failed to update response.' });
  }
}

// =========================================================================
// DONOR ENDPOINTS
// =========================================================================

async function getDonorOverview(req, res) {
  try {
    const user = req.user;
    const eligibility = evaluateEligibility(user);

    const openRequests = await all(
      `SELECT ur.*, bc.name as center_name, bc.address as center_address, bc.ville as center_ville
       FROM urgent_requests ur
       JOIN blood_centers bc ON ur.center_id = bc.id
       WHERE ur.statut = 'OUVERTE'
       ORDER BY ur.created_at DESC`
    );

    const myResponses = await all(
      `SELECT * FROM request_responses WHERE donor_id = ?`,
      [user.id]
    );
    const respMap = {};
    myResponses.forEach(r => { respMap[r.request_id] = r; });

    const alerts = openRequests
      .filter(reqItem => {
        const compatibleDonors = CAN_RECEIVE_FROM[reqItem.groupe_sanguin] || [];
        return compatibleDonors.includes(user.groupe_sanguin);
      })
      .map((reqItem, idx) => {
        const existingResp = respMap[reqItem.id];
        return {
          ...reqItem,
          distance_km: existingResp ? existingResp.distance_km : Number((2.8 + idx * 1.4).toFixed(1)),
          my_response: existingResp ? existingResp.statut : null
        };
      });

    const history = await all(
      `SELECT d.*, bc.name as center_name, bc.ville as center_ville
       FROM donations d
       JOIN blood_centers bc ON d.center_id = bc.id
       WHERE d.donor_id = ?
       ORDER BY d.date_don DESC, d.created_at DESC`,
      [user.id]
    );

    const hasRapid = myResponses.some(r => r.statut === 'ACCEPTED' || r.statut === 'CONFIRMED');
    const badges = computeBadges(history.length, user.groupe_sanguin, hasRapid);

    return res.json({
      success: true,
      user: {
        ...user,
        disponible: Boolean(user.disponible)
      },
      eligibility,
      alerts,
      history,
      badges
    });
  } catch (err) {
    console.error('getDonorOverview error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load donor overview.' });
  }
}

async function respondToAlert(req, res) {
  try {
    const { requestId } = req.params;
    const { action } = req.body; // 'ACCEPTED' or 'DECLINED'

    const reqItem = await get(
      `SELECT ur.*, bc.name as center_name, bc.address as center_address
       FROM urgent_requests ur
       JOIN blood_centers bc ON ur.center_id = bc.id
       WHERE ur.id = ?`,
      [requestId]
    );

    if (!reqItem) {
      return res.status(404).json({ success: false, message: 'Urgent request not found.' });
    }
    if (reqItem.statut !== 'OUVERTE') {
      return res.status(400).json({ success: false, message: 'Need already covered, thank you! (UC4 1a)' });
    }

    const statut = action === 'DECLINED' ? 'DECLINED' : 'ACCEPTED';
    if (statut === 'ACCEPTED') {
      const eligibility = evaluateEligibility(req.user);
      if (!eligibility.eligible) {
        return res.status(400).json({
          success: false,
          message: `Cannot accept alert: ${eligibility.reasons.join(' ')}`
        });
      }
    }

    const existing = await get(
      `SELECT id FROM request_responses WHERE request_id = ? AND donor_id = ?`,
      [requestId, req.user.id]
    );

    if (existing) {
      await run(`UPDATE request_responses SET statut = ?, responded_at = CURRENT_TIMESTAMP WHERE id = ?`, [statut, existing.id]);
    } else {
      await run(
        `INSERT INTO request_responses (request_id, donor_id, statut, distance_km) VALUES (?, ?, ?, ?)`,
        [requestId, req.user.id, statut, 3.2]
      );
    }

    await logAudit(
      req.user.nom,
      req.user.role,
      statut === 'ACCEPTED' ? 'ALERT_ACCEPTED' : 'ALERT_DECLINED',
      `${req.user.nom} (${req.user.groupe_sanguin}) ${statut.toLowerCase()} ${reqItem.groupe_sanguin} request at ${reqItem.center_name}`
    );

    return res.json({
      success: true,
      statut,
      center_name: reqItem.center_name,
      center_address: reqItem.center_address,
      message: statut === 'ACCEPTED'
        ? `Alert accepted! Directions: ${reqItem.center_name} — ${reqItem.center_address}.`
        : 'Alert declined. You will not receive reminders for this request (UC4 2a).'
    });
  } catch (err) {
    console.error('respondToAlert error:', err);
    return res.status(500).json({ success: false, message: 'Failed to record response.' });
  }
}

// =========================================================================
// ADMIN PORTAL ENDPOINTS
// =========================================================================

async function getAdminOverview(req, res) {
  try {
    const donorsRow = await get(`SELECT COUNT(*) as count FROM users WHERE role = 'DONOR'`);
    const verifiedRow = await get(`SELECT COUNT(*) as count FROM blood_centers WHERE status = 'VERIFIED'`);
    const fulfilledRow = await get(`SELECT COUNT(*) as count FROM urgent_requests WHERE statut = 'COUVERTE'`);
    const donationsRow = await get(`SELECT COUNT(*) as count FROM donations`);

    const stocks = await all(`SELECT groupe_sanguin, SUM(unites) as total_unites, SUM(target_7d) as total_target FROM blood_stocks GROUP BY groupe_sanguin`);
    const nationalByBloodType = stocks.map(s => ({
      groupe_sanguin: s.groupe_sanguin,
      unites: s.total_unites,
      target: s.total_target,
      pct: Math.min(100, Math.round((s.total_unites / Math.max(1, s.total_target)) * 100))
    }));

    const totalUnits = stocks.reduce((acc, s) => acc + s.total_unites, 0);
    const totalTarget = stocks.reduce((acc, s) => acc + s.total_target, 0);
    const nationalStockHealth = totalTarget > 0 ? ((totalUnits / totalTarget) * 100).toFixed(1) : '0.0';

    const centers = await all(`SELECT * FROM blood_centers ORDER BY CASE status WHEN 'PENDING' THEN 1 WHEN 'VERIFIED' THEN 2 ELSE 3 END, created_at DESC`);

    // Compute dynamic regional health from verified centers + their stocks
    const regionalRows = await all(`
      SELECT bc.name, bc.ville, COALESCE(SUM(bs.unites), 0) as unites, COALESCE(SUM(bs.target_7d), 1) as target
      FROM blood_centers bc
      LEFT JOIN blood_stocks bs ON bc.id = bs.center_id
      WHERE bc.status = 'VERIFIED'
      GROUP BY bc.id
      ORDER BY bc.id ASC
    `);
    const regionalHealth = regionalRows.map(r => {
      const pct = Math.min(100, Math.round((r.unites / Math.max(1, r.target)) * 100));
      const status = pct < 45 ? 'Critical' : pct < 70 ? 'Low' : 'Healthy';
      return { region: r.name, ville: r.ville, pct, status };
    });

    const auditLogs = await all(`SELECT * FROM audit_logs ORDER BY id DESC LIMIT 12`);

    return res.json({
      success: true,
      kpis: {
        activeDonors: donorsRow.count,
        verifiedCenters: verifiedRow.count,
        fulfilledRequests: fulfilledRow.count + donationsRow.count,
        nationalStockHealth: `${nationalStockHealth}%`
      },
      nationalByBloodType,
      regionalHealth,
      centers,
      auditLogs
    });
  } catch (err) {
    console.error('getAdminOverview error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load admin overview.' });
  }
}

async function approveCenter(req, res) {
  try {
    const { centerId } = req.params;
    const center = await get('SELECT * FROM blood_centers WHERE id = ?', [centerId]);
    if (!center) {
      return res.status(404).json({ success: false, message: 'Center not found.' });
    }

    await run(`UPDATE blood_centers SET status = 'VERIFIED', rejection_reason = NULL WHERE id = ?`, [centerId]);
    await run(`UPDATE users SET center_verified = 1 WHERE center_id = ?`, [centerId]);

    const existingStock = await get('SELECT COUNT(*) as count FROM blood_stocks WHERE center_id = ?', [centerId]);
    if (existingStock.count === 0) {
      for (const grp of BLOOD_TYPES) {
        await run(
          `INSERT INTO blood_stocks (center_id, groupe_sanguin, unites, seuil_min, target_7d) VALUES (?, ?, 20, 15, 35)`,
          [centerId, grp]
        );
      }
    }

    await logAudit(req.user.nom, req.user.role, 'CENTER_APPROVED', `Approved partner center ${center.name} (${center.ville})`);

    return res.json({
      success: true,
      message: `${center.name} has been verified and activated (UC6).`
    });
  } catch (err) {
    console.error('approveCenter error:', err);
    return res.status(500).json({ success: false, message: 'Failed to approve center.' });
  }
}

async function rejectCenter(req, res) {
  try {
    const { centerId } = req.params;
    const { reason = 'Incomplete documentation' } = req.body;
    const center = await get('SELECT * FROM blood_centers WHERE id = ?', [centerId]);
    if (!center) {
      return res.status(404).json({ success: false, message: 'Center not found.' });
    }

    await run(`UPDATE blood_centers SET status = 'REJECTED', rejection_reason = ? WHERE id = ?`, [reason.trim(), centerId]);
    await logAudit(req.user.nom, req.user.role, 'CENTER_REJECTED', `Rejected ${center.name}: ${reason.trim()}`);

    return res.json({
      success: true,
      message: `${center.name} rejected: ${reason}`
    });
  } catch (err) {
    console.error('rejectCenter error:', err);
    return res.status(500).json({ success: false, message: 'Failed to reject center.' });
  }
}

module.exports = {
  getPublicOverview,
  getCenterOverview,
  adjustCenterStock,
  createUrgentRequest,
  confirmDonorResponse,
  markIneligibleOnSite,
  getDonorOverview,
  respondToAlert,
  getAdminOverview,
  approveCenter,
  rejectCenter
};

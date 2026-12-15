const { get, run, all, logAudit } = require('../config/db');
const { BLOOD_TYPES, CAN_RECEIVE_FROM } = require('../utils/eligibility');
const { proximity } = require('../utils/geo');
const RULES = require('../config/medicalRules');
const { findMatchingDonors } = require('../services/matching');
const { eligibilityFor, countDonationsLast12Months } = require('../services/donorStats');
const { notify, notifyMany } = require('../services/notify');
const { loadResponseCounts } = require('./communityController');
const { recordMovement, forecastCenter } = require('../services/forecast');
const push = require('../services/push');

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

// ---------------- Free web push (VAPID) ----------------

async function getPushKey(req, res) {
  try {
    return res.json({ success: true, publicKey: await push.getPublicKey() });
  } catch (err) {
    console.error('getPushKey error:', err);
    return res.status(500).json({ success: false, message: 'Push is not available.' });
  }
}

async function subscribePush(req, res) {
  try {
    await push.saveSubscription(req.user.id, req.body && req.body.subscription);
    return res.json({ success: true, message: 'Notifications enabled on this browser.' });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

async function unsubscribePush(req, res) {
  const endpoint = req.body && typeof req.body.endpoint === 'string' ? req.body.endpoint : '';
  await push.removeSubscription(req.user.id, endpoint);
  return res.json({ success: true, message: 'Notifications disabled on this browser.' });
}

// GET /public/config — medical rules and legal notices shown in the UI (M-04)
function getPublicConfig(req, res) {
  return res.json({
    success: true,
    rules: {
      intervalDays: RULES.INTERVAL_DAYS,
      maxPerYear: RULES.MAX_PER_YEAR,
      minAge: RULES.MIN_AGE,
      maxAge: RULES.MAX_AGE,
      minWeightKg: RULES.MIN_WEIGHT_KG,
      livesPerDonation: RULES.LIVES_PER_DONATION,
      bagVolumeMl: RULES.BAG_VOLUME_ML
    },
    legalNotices: RULES.LEGAL_NOTICES
  });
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
    const forecast = await forecastCenter(centerId);
    const forecastByType = Object.fromEntries(forecast.map(f => [f.groupe_sanguin, f]));
    const stocks = stocksRaw.map(s => ({
      ...s,
      status: computeStockStatus(s.unites, s.seuil_min),
      forecast: forecastByType[s.groupe_sanguin] || null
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

    // Community requests routed to this center (M-02): the agent confirms the donations (M-03)
    const communityRaw = await all(
      `SELECT cr.*, u.nom AS requester_name FROM community_requests cr JOIN users u ON cr.requester_id = u.id
        WHERE cr.center_id = ? AND cr.statut = 'OUVERTE' ORDER BY cr.created_at DESC`,
      [centerId]
    );
    const communityRequests = [];
    for (const c of communityRaw) {
      const donors = await all(
        `SELECT r.id AS response_id, r.statut, r.responded_at, u.id AS donor_id, u.nom, u.groupe_sanguin,
                u.telephone, u.referral_code, u.precheck_result, u.precheck_at
           FROM community_responses r JOIN users u ON r.donor_id = u.id
          WHERE r.request_id = ? AND r.statut IN ('ACCEPTED', 'ARRIVED', 'DONATED', 'INELIGIBLE')
          ORDER BY CASE r.statut WHEN 'ARRIVED' THEN 1 WHEN 'ACCEPTED' THEN 2 ELSE 3 END`,
        [c.id]
      );
      communityRequests.push({ ...c, donors, ...(await loadResponseCounts(c.id)) });
    }

    const appointments = await all(
      `SELECT a.*, u.nom AS donor_name, u.groupe_sanguin, u.telephone, u.referral_code, u.precheck_result, u.precheck_at
         FROM appointments a JOIN users u ON a.donor_id = u.id
        WHERE a.center_id = ? AND a.statut = 'BOOKED' AND a.slot_date >= date('now', 'localtime')
        ORDER BY a.slot_date, a.slot_time LIMIT 30`,
      [centerId]
    );

    return res.json({
      success: true,
      center,
      stocks,
      requests,
      communityRequests,
      appointments,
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
    const { groupe_sanguin, delta, dispatched_to = '' } = req.body;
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
    await recordMovement(centerId, stock.groupe_sanguin, change, change > 0 ? 'IN' : 'OUT');

    const status = computeStockStatus(newUnits, stock.seuil_min);
    const belowThreshold = newUnits <= stock.seuil_min;

    // F-01 "Where did my blood go?": bags leaving the center towards a hospital are traced
    // back to the oldest undispatched donations of that type (FIFO) and their donors are told.
    let dispatchedDonors = 0;
    const hospital = String(dispatched_to || '').trim().slice(0, 120);
    if (change < 0 && hospital) {
      const toTrace = await all(
        `SELECT d.id, d.donor_id FROM donations d
          WHERE d.center_id = ? AND d.groupe_sanguin = ? AND d.dispatched_to IS NULL AND d.statut = 'CONFIRMED'
          ORDER BY d.date_don ASC, d.id ASC LIMIT ?`,
        [centerId, groupe_sanguin.toUpperCase(), Math.abs(change)]
      );
      const todayStr = new Date().toISOString().split('T')[0];
      for (const d of toTrace) {
        await run(`UPDATE donations SET dispatched_to = ?, dispatched_at = ? WHERE id = ?`, [hospital, todayStr, d.id]);
        await notify(d.donor_id, {
          type: 'BLOOD_JOURNEY',
          title: 'Your blood is on its way to a patient ❤',
          body: `A bag from your donation left the center for ${hospital}. Thank you!`,
          link: '#donorJourneyList',
          dedupeKey: `journey-${d.id}`
        });
      }
      dispatchedDonors = toTrace.length;
    }

    await logAudit(
      req.user.nom,
      req.user.role,
      'STOCK_UPDATED',
      `${groupe_sanguin.toUpperCase()} adjusted by ${change > 0 ? '+' + change : change} -> ${newUnits} bags (${status})${hospital && change < 0 ? ` · sent to ${hospital}` : ''}`
    );

    return res.json({
      success: true,
      groupe_sanguin: groupe_sanguin.toUpperCase(),
      unites: newUnits,
      seuil_min: stock.seuil_min,
      status,
      belowThreshold,
      dispatchedDonors,
      message: dispatchedDonors > 0
        ? `Stock updated to ${newUnits} bags. ${dispatchedDonors} donor(s) notified that their blood went to ${hospital}.`
        : belowThreshold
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

    // matching-service stand-in: compatible + available + eligible (Moroccan rules) + nearby
    const matched = await findMatchingDonors({
      groupe_sanguin: groupe_sanguin.toUpperCase(),
      ville: center?.ville,
      latitude: center?.latitude,
      longitude: center?.longitude
    });
    const notifiedCount = matched.length;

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

    // donors.matched → notification (in-app until notification-service / Firebase)
    await notifyMany(matched.map(m => m.id), donorId => ({
      type: 'CENTER_ALERT',
      title: `${urgence} need: ${groupe_sanguin.toUpperCase()} at ${center?.name || 'a center near you'}`,
      body: `Deadline: ${date_limite}. Open BloodLink to accept and get directions.`,
      link: '#donorAlertsContainer',
      dedupeKey: `center-alert-${result.id}-${donorId}`
    }));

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
    await recordMovement(resp.center_id, resp.req_blood, 1, 'DONATION');

    const confirmedCountRow = await get(
      `SELECT COUNT(*) as count FROM request_responses WHERE request_id = ? AND statut = 'CONFIRMED'`,
      [resp.request_id]
    );
    if (confirmedCountRow.count >= resp.unites_demandees) {
      await run(`UPDATE urgent_requests SET statut = 'COUVERTE' WHERE id = ?`, [resp.request_id]);
    }

    await notify(resp.donor_id, {
      type: 'DONATION_CONFIRMED',
      title: 'Donation confirmed — thank you!',
      body: 'Your donation was recorded. Share your donor card to inspire friends.',
      link: '#donorShareCard',
      dedupeKey: `donation-confirmed-urgent-${responseId}`
    });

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

// Shared by community confirmations, appointment check-ins and walk-ins:
// records a CONFIRMED donation at the center, starts the donor's recovery period,
// increments the center stock for the donor's blood type (donation.confirmed).
async function recordDonation({ donorId, centerId, requestId = null, communityRequestId = null }) {
  const donor = await get('SELECT id, nom, groupe_sanguin FROM users WHERE id = ?', [donorId]);
  const todayStr = new Date().toISOString().split('T')[0];
  const result = await run(
    `INSERT INTO donations (donor_id, center_id, request_id, community_request_id, date_don, volume_ml, groupe_sanguin, statut)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'CONFIRMED')`,
    [donorId, centerId, requestId, communityRequestId, todayStr, RULES.BAG_VOLUME_ML, donor.groupe_sanguin]
  );
  await run(`UPDATE users SET dernier_don = ? WHERE id = ?`, [todayStr, donorId]);
  await run(
    `UPDATE blood_stocks SET unites = unites + 1, updated_at = CURRENT_TIMESTAMP WHERE center_id = ? AND groupe_sanguin = ?`,
    [centerId, donor.groupe_sanguin]
  );
  await recordMovement(centerId, donor.groupe_sanguin, 1, 'DONATION');
  await notify(donorId, {
    type: 'DONATION_CONFIRMED',
    title: 'Donation confirmed — thank you!',
    body: 'Your donation was recorded. Your donor card is ready to share.',
    link: '#donorShareCard',
    dedupeKey: `donation-confirmed-${result.id}`
  });
  return { donationId: result.id, donor };
}

// Fails unless the donor passes the platform pre-screening; the physician still decides on site.
async function assertEligibleForRecording(donorId, res) {
  const donor = await get('SELECT * FROM users WHERE id = ?', [donorId]);
  const elig = await eligibilityFor(donor);
  if (!elig.eligible) {
    res.status(400).json({ success: false, message: `Cannot record donation: ${elig.reasons.join(' ')}` });
    return false;
  }
  return true;
}

// POST /center/community-responses/:responseId/confirm (M-03)
async function confirmCommunityResponse(req, res) {
  try {
    const centerId = req.user.center_id || 1;
    const resp = await get(
      `SELECT r.*, cr.center_id, cr.unites_demandees, cr.requester_id, cr.patient_name, cr.groupe_sanguin AS needed,
              cr.statut AS request_statut, u.nom AS donor_name
         FROM community_responses r
         JOIN community_requests cr ON r.request_id = cr.id
         JOIN users u ON r.donor_id = u.id
        WHERE r.id = ?`,
      [req.params.responseId]
    );
    if (!resp) return res.status(404).json({ success: false, message: 'Donor answer not found.' });
    if (req.user.role !== 'ADMIN' && resp.center_id !== centerId) {
      return res.status(403).json({ success: false, message: 'This request is routed to another center.' });
    }
    if (!['ACCEPTED', 'ARRIVED'].includes(resp.statut)) {
      return res.status(400).json({ success: false, message: 'Only an accepted or arrived donor can be confirmed.' });
    }
    if (!(await assertEligibleForRecording(resp.donor_id, res))) return;

    await run(`UPDATE community_responses SET statut = 'DONATED' WHERE id = ?`, [resp.id]);
    await recordDonation({ donorId: resp.donor_id, centerId: resp.center_id, communityRequestId: resp.request_id });

    const { donatedCount } = await loadResponseCounts(resp.request_id);
    let message = `${resp.donor_name}'s donation confirmed for patient ${resp.patient_name}. Stock and eligibility updated.`;
    if (donatedCount >= resp.unites_demandees && resp.request_statut === 'OUVERTE') {
      await run(`UPDATE community_requests SET statut = 'COUVERTE', closed_reason = 'Goal reached' WHERE id = ?`, [resp.request_id]);
      message += ' Goal reached — request closed.';
    }
    await notify(resp.requester_id, {
      type: 'COMMUNITY_DONATED',
      title: `${resp.donor_name} donated for ${resp.patient_name}`,
      body: `${donatedCount}/${resp.unites_demandees} donation(s) confirmed by the center.`,
      link: '#communityMineList',
      dedupeKey: `community-donated-${resp.id}`
    });
    await logAudit(req.user.nom, req.user.role, 'COMMUNITY_DONATION_CONFIRMED',
      `Confirmed ${resp.donor_name}'s donation for community request #${resp.request_id}`);

    return res.json({ success: true, message });
  } catch (err) {
    console.error('confirmCommunityResponse error:', err);
    return res.status(500).json({ success: false, message: 'Failed to confirm donation.' });
  }
}

// POST /center/community-responses/:responseId/ineligible
async function markCommunityIneligible(req, res) {
  try {
    const centerId = req.user.center_id || 1;
    const resp = await get(
      `SELECT r.*, cr.center_id, u.nom AS donor_name FROM community_responses r
         JOIN community_requests cr ON r.request_id = cr.id JOIN users u ON r.donor_id = u.id WHERE r.id = ?`,
      [req.params.responseId]
    );
    if (!resp) return res.status(404).json({ success: false, message: 'Donor answer not found.' });
    if (req.user.role !== 'ADMIN' && resp.center_id !== centerId) {
      return res.status(403).json({ success: false, message: 'This request is routed to another center.' });
    }
    await run(`UPDATE community_responses SET statut = 'INELIGIBLE' WHERE id = ?`, [resp.id]);
    await logAudit(req.user.nom, req.user.role, 'DONOR_INELIGIBLE_ON_SITE',
      `Marked ${resp.donor_name} as Not Eligible on Site for community request #${resp.request_id}`);
    return res.json({ success: true, message: 'Marked as Not Eligible on Site. No donation recorded.' });
  } catch (err) {
    console.error('markCommunityIneligible error:', err);
    return res.status(500).json({ success: false, message: 'Failed to update response.' });
  }
}

// POST /center/community/:id/verify — "Verified by the center" badge on a community request.
// Free replacement for SMS/OTP checks: the center that will collect the blood confirms that the
// patient is really expected / treated, which is the strongest proof against fake requests.
async function verifyCommunityRequest(req, res) {
  try {
    const centerId = req.user.center_id || 1;
    const request = await get(`SELECT * FROM community_requests WHERE id = ?`, [req.params.id]);
    if (!request) return res.status(404).json({ success: false, message: 'Community request not found.' });
    if (req.user.role !== 'ADMIN' && request.center_id !== centerId) {
      return res.status(403).json({ success: false, message: 'This request is routed to another center.' });
    }
    if (request.statut !== 'OUVERTE') {
      return res.status(409).json({ success: false, message: 'Only open requests can be verified.' });
    }
    if (request.verified_at) {
      return res.json({ success: true, message: 'This request is already verified.' });
    }
    const center = await get(`SELECT name FROM blood_centers WHERE id = ?`, [request.center_id]);
    const by = center ? center.name : req.user.nom;
    await run(`UPDATE community_requests SET verified_at = CURRENT_TIMESTAMP, verified_by = ? WHERE id = ?`, [by, request.id]);
    await notify(request.requester_id, {
      type: 'COMMUNITY_VERIFIED',
      title: 'Your request was verified by the center ✔',
      body: `${by} confirmed your request for ${request.patient_name}. Donors now see a "Verified" badge.`,
      link: '#communityWorkspace',
      dedupeKey: `community-verified-${request.id}`
    });
    await logAudit(req.user.nom, req.user.role, 'COMMUNITY_VERIFIED', `Verified community request #${request.id} (${request.groupe_sanguin} for ${request.patient_name})`);
    return res.json({ success: true, message: 'Request verified: donors will see the badge.' });
  } catch (err) {
    console.error('verifyCommunityRequest error:', err);
    return res.status(500).json({ success: false, message: 'Failed to verify the request.' });
  }
}

// GET /center/donors/lookup?code=BL00001 — donor card / QR check-in (F-05)
async function lookupDonor(req, res) {
  try {
    const code = String(req.query.code || '').trim().toUpperCase();
    const donor = await get(
      `SELECT id, nom, groupe_sanguin, sexe, date_naissance, poids, dernier_don, ville, telephone, referral_code,
              precheck_at, precheck_result, precheck_flags
         FROM users WHERE role = 'DONOR' AND upper(referral_code) = ?`,
      [code]
    );
    if (!donor) return res.status(404).json({ success: false, message: `No donor found with code ${code}.` });
    const eligibility = await eligibilityFor(donor);
    const appointment = await get(
      `SELECT * FROM appointments WHERE donor_id = ? AND center_id = ? AND statut = 'BOOKED'
        ORDER BY slot_date, slot_time LIMIT 1`,
      [donor.id, req.user.center_id || 1]
    );
    return res.json({
      success: true,
      donor: { ...donor, precheck_flags: safeJson(donor.precheck_flags, []) },
      eligibility,
      appointment
    });
  } catch (err) {
    console.error('lookupDonor error:', err);
    return res.status(500).json({ success: false, message: 'Lookup failed.' });
  }
}

// POST /center/donors/:donorId/donate — walk-in or appointment check-in (F-02, F-05)
async function recordWalkInDonation(req, res) {
  try {
    const centerId = req.user.center_id || 1;
    const donorId = Number(req.params.donorId);
    const donor = await get(`SELECT id, nom FROM users WHERE id = ? AND role = 'DONOR'`, [donorId]);
    if (!donor) return res.status(404).json({ success: false, message: 'Donor not found.' });
    if (!(await assertEligibleForRecording(donorId, res))) return;

    await recordDonation({ donorId, centerId });
    await run(
      `UPDATE appointments SET statut = 'DONE' WHERE donor_id = ? AND center_id = ? AND statut = 'BOOKED'
         AND slot_date <= date('now', 'localtime', '+1 day')`,
      [donorId, centerId]
    );
    await logAudit(req.user.nom, req.user.role, 'DONATION_CONFIRMED', `Checked in and confirmed donation of ${donor.nom}`);
    return res.json({ success: true, message: `Donation of ${donor.nom} confirmed. Stock and eligibility updated.` });
  } catch (err) {
    console.error('recordWalkInDonation error:', err);
    return res.status(500).json({ success: false, message: 'Failed to record donation.' });
  }
}

// POST /center/appointments/:id/no-show
async function markNoShow(req, res) {
  try {
    const appt = await get('SELECT * FROM appointments WHERE id = ?', [req.params.id]);
    if (!appt || (req.user.role !== 'ADMIN' && appt.center_id !== (req.user.center_id || 1))) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }
    await run(`UPDATE appointments SET statut = 'NO_SHOW' WHERE id = ?`, [appt.id]);
    return res.json({ success: true, message: 'Marked as no-show.' });
  } catch (err) {
    console.error('markNoShow error:', err);
    return res.status(500).json({ success: false, message: 'Failed to update appointment.' });
  }
}

function safeJson(text, fallback) {
  try { return text ? JSON.parse(text) : fallback; } catch { return fallback; }
}

// =========================================================================
// DONOR ENDPOINTS
// =========================================================================

const PRECHECK_QUESTIONS = [
  { id: 'unwell', label: 'I have a fever, cold, flu or feel unwell today', delay: 'until fully recovered' },
  { id: 'medication', label: 'I took antibiotics or other medication in the last 7 days', delay: 'depends on the medication' },
  { id: 'tattoo', label: 'I had a tattoo, piercing or acupuncture in the last 4 months', delay: 'usually 4 months' },
  { id: 'dental', label: 'I had dental care, an operation or an endoscopy recently', delay: 'from 1 day to several months' },
  { id: 'pregnancy', label: 'I am pregnant, breastfeeding or gave birth in the last 6 months', delay: 'usually 6 months after birth' },
  { id: 'travel', label: 'I travelled to a malaria or tropical region in the last 4 months', delay: 'usually 4 months' },
  { id: 'risk', label: 'I had a new sexual partner or a risky exposure in the last 4 months', delay: 'usually 4 months' }
];
const PRECHECK_VALID_DAYS = 3;

function precheckStatus(user) {
  if (!user.precheck_at) return { done: false, valid: false, result: null, flags: [] };
  const ageDays = (Date.now() - new Date(user.precheck_at).getTime()) / 86400000;
  return {
    done: true,
    valid: ageDays <= PRECHECK_VALID_DAYS,
    at: user.precheck_at,
    result: user.precheck_result,
    flags: safeJson(user.precheck_flags, [])
  };
}

// Regularity streak: consecutive donations given within 30 days after the donor became eligible again
function computeDonorStats(history, user) {
  const sex = user.sexe === 'M' || user.sexe === 'F' ? user.sexe : RULES.DEFAULT_SEX;
  const interval = RULES.INTERVAL_DAYS[sex];
  const dates = history.map(h => new Date(h.date_don)).filter(d => !Number.isNaN(d.getTime())).sort((a, b) => b - a);
  let streak = dates.length > 0 ? 1 : 0;
  for (let i = 0; i < dates.length - 1; i++) {
    const gap = (dates[i] - dates[i + 1]) / 86400000;
    if (gap <= interval + 30) streak++;
    else break;
  }
  const total = history.length;
  return {
    totalDonations: total,
    totalLiters: Number(((total * RULES.BAG_VOLUME_ML) / 1000).toFixed(2)),
    livesHelped: total * RULES.LIVES_PER_DONATION,
    onTimeStreak: streak,
    dispatchedCount: history.filter(h => h.dispatched_to).length,
    lastDonation: dates[0] ? dates[0].toISOString().split('T')[0] : null
  };
}

async function getDonorOverview(req, res) {
  try {
    const user = req.user;
    const eligibility = await eligibilityFor(user);

    const openRequests = await all(
      `SELECT ur.*, bc.name as center_name, bc.address as center_address, bc.ville as center_ville,
              bc.latitude AS center_latitude, bc.longitude AS center_longitude
       FROM urgent_requests ur
       JOIN blood_centers bc ON ur.center_id = bc.id
       WHERE ur.statut = 'OUVERTE'
       ORDER BY ur.created_at DESC`
    );

    const myResponses = await all(`SELECT * FROM request_responses WHERE donor_id = ?`, [user.id]);
    const respMap = {};
    myResponses.forEach(r => { respMap[r.request_id] = r; });

    const alerts = openRequests
      .filter(reqItem => (CAN_RECEIVE_FROM[reqItem.groupe_sanguin] || []).includes(user.groupe_sanguin))
      .map(reqItem => {
        const existingResp = respMap[reqItem.id];
        const { nearby, distance_km } = proximity(user, {
          ville: reqItem.center_ville, latitude: reqItem.center_latitude, longitude: reqItem.center_longitude
        });
        return {
          ...reqItem,
          nearby,
          distance_km: existingResp?.distance_km ?? distance_km,
          my_response: existingResp ? existingResp.statut : null
        };
      })
      .sort((a, b) => Number(b.nearby) - Number(a.nearby));

    const history = await all(
      `SELECT d.*, bc.name as center_name, bc.ville as center_ville, cr.patient_name AS community_patient
       FROM donations d
       JOIN blood_centers bc ON d.center_id = bc.id
       LEFT JOIN community_requests cr ON d.community_request_id = cr.id
       WHERE d.donor_id = ?
       ORDER BY d.date_don DESC, d.created_at DESC`,
      [user.id]
    );

    const referral = await get(
      `SELECT COUNT(*) AS invited,
              SUM(CASE WHEN EXISTS (SELECT 1 FROM donations d WHERE d.donor_id = u.id) THEN 1 ELSE 0 END) AS donated
         FROM users u WHERE u.referred_by = ?`,
      [user.id]
    );

    const appointments = await all(
      `SELECT a.*, bc.name AS center_name, bc.address AS center_address, bc.ville AS center_ville
         FROM appointments a JOIN blood_centers bc ON a.center_id = bc.id
        WHERE a.donor_id = ? AND a.statut = 'BOOKED' ORDER BY a.slot_date, a.slot_time`,
      [user.id]
    );

    const hasRapid = myResponses.some(r => r.statut === 'ACCEPTED' || r.statut === 'CONFIRMED');
    const badges = computeBadges(history.length, user.groupe_sanguin, hasRapid);
    badges.push({
      id: 'ambassador',
      title: 'Ambassador',
      desc: 'A friend joined BloodLink with your invite link',
      icon: 'campaign',
      earned: (referral.invited || 0) >= 1
    });

    return res.json({
      success: true,
      user: {
        ...user,
        disponible: Boolean(user.disponible),
        share_prefs: safeJson(user.share_prefs, {})
      },
      eligibility,
      alerts,
      history,
      journey: history.filter(h => h.dispatched_to),
      badges,
      stats: computeDonorStats(history, user),
      referral: { code: user.referral_code, invited: referral.invited || 0, donated: referral.donated || 0 },
      appointments,
      precheck: precheckStatus(user),
      precheckQuestions: PRECHECK_QUESTIONS,
      legalNotices: RULES.LEGAL_NOTICES
    });
  } catch (err) {
    console.error('getDonorOverview error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load donor overview.' });
  }
}

// POST /donor/precheck — non-binding pre-donation questionnaire (F-03, M-05)
async function submitPrecheck(req, res) {
  try {
    const answers = req.body.answers || {};
    const flags = PRECHECK_QUESTIONS
      .filter(q => answers[q.id] === true)
      .filter(q => !(q.id === 'pregnancy' && req.user.sexe === 'M'))
      .map(q => ({ id: q.id, label: q.label, delay: q.delay }));
    const result = flags.length === 0 ? 'GO' : 'CHECK';
    await run(
      `UPDATE users SET precheck_at = ?, precheck_result = ?, precheck_flags = ? WHERE id = ?`,
      [new Date().toISOString(), result, JSON.stringify(flags), req.user.id]
    );
    return res.json({
      success: true,
      result,
      flags,
      message: result === 'GO'
        ? 'No contra-indication declared. Eat and drink normally before you go. The physician at the center makes the final decision.'
        : 'Some answers may require a waiting period. You are NOT refused: call the center or ask the physician on site before travelling.'
    });
  } catch (err) {
    console.error('submitPrecheck error:', err);
    return res.status(500).json({ success: false, message: 'Failed to save questionnaire.' });
  }
}

// PUT /donor/share-prefs — what may appear on the public share card (S-03, privacy by default)
async function updateSharePrefs(req, res) {
  try {
    const allowed = ['showBloodType', 'showCity', 'showCenter', 'showName'];
    const prefs = {};
    for (const k of allowed) prefs[k] = req.body[k] === true;
    await run(`UPDATE users SET share_prefs = ? WHERE id = ?`, [JSON.stringify(prefs), req.user.id]);
    return res.json({ success: true, prefs, message: 'Sharing preferences saved.' });
  } catch (err) {
    console.error('updateSharePrefs error:', err);
    return res.status(500).json({ success: false, message: 'Failed to save preferences.' });
  }
}

// =========================================================================
// APPOINTMENTS (F-02)
// =========================================================================
const SLOT_CAPACITY = 4;

function slotTimesFor(center) {
  const [open, close] = String(center.opening_hours || '09:00-16:00').split('-');
  const startH = parseInt(open, 10) || 9;
  const endH = parseInt(close, 10) || 16;
  const times = [];
  for (let h = startH; h < endH; h++) times.push(`${String(h).padStart(2, '0')}:00`);
  return times;
}

function localDateStr(d = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// GET /donor/centers/:centerId/slots?date=YYYY-MM-DD
async function getCenterSlots(req, res) {
  try {
    const center = await get(`SELECT * FROM blood_centers WHERE id = ? AND status = 'VERIFIED'`, [req.params.centerId]);
    if (!center) return res.status(404).json({ success: false, message: 'Center not found.' });
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : localDateStr();
    const booked = await all(
      `SELECT slot_time, COUNT(*) AS c FROM appointments WHERE center_id = ? AND slot_date = ? AND statut = 'BOOKED' GROUP BY slot_time`,
      [center.id, date]
    );
    const bookedMap = Object.fromEntries(booked.map(b => [b.slot_time, b.c]));
    const now = new Date();
    const slots = slotTimesFor(center).map(time => {
      const past = new Date(`${date}T${time}`) <= now;
      const left = SLOT_CAPACITY - (bookedMap[time] || 0);
      return { time, left: Math.max(0, left), available: !past && left > 0 };
    });
    return res.json({ success: true, center: { id: center.id, name: center.name, opening_hours: center.opening_hours }, date, slots });
  } catch (err) {
    console.error('getCenterSlots error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load slots.' });
  }
}

// POST /donor/appointments { center_id, slot_date, slot_time }
async function bookAppointment(req, res) {
  try {
    const { center_id, slot_date, slot_time } = req.body;
    const center = await get(`SELECT * FROM blood_centers WHERE id = ? AND status = 'VERIFIED'`, [center_id]);
    if (!center) return res.status(400).json({ success: false, message: 'Please choose a verified center.' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(slot_date || '') || !slotTimesFor(center).includes(slot_time)) {
      return res.status(400).json({ success: false, message: 'Please choose a valid date and time slot.' });
    }
    const when = new Date(`${slot_date}T${slot_time}`);
    const maxDate = new Date(Date.now() + 30 * 86400000);
    if (when <= new Date() || when > maxDate) {
      return res.status(400).json({ success: false, message: 'Appointments can be booked from now up to 30 days ahead.' });
    }

    // Respect the medical interval: no booking before the donor is eligible again (M-01)
    const elig = await eligibilityFor(req.user);
    if (elig.nextEligibleDate && slot_date < elig.nextEligibleDate) {
      return res.status(400).json({ success: false, message: `You can book from ${elig.nextEligibleDate} (recovery period).` });
    }
    const blocking = elig.reasons.filter(r => !r.startsWith('Recovery period'));
    if (blocking.length) {
      return res.status(400).json({ success: false, message: blocking.join(' ') });
    }

    const active = await get(`SELECT id FROM appointments WHERE donor_id = ? AND statut = 'BOOKED'`, [req.user.id]);
    if (active) return res.status(400).json({ success: false, message: 'You already have an appointment. Cancel it to book another one.' });

    const taken = await get(
      `SELECT COUNT(*) AS c FROM appointments WHERE center_id = ? AND slot_date = ? AND slot_time = ? AND statut = 'BOOKED'`,
      [center.id, slot_date, slot_time]
    );
    if (taken.c >= SLOT_CAPACITY) return res.status(409).json({ success: false, message: 'This slot is full. Please choose another one.' });

    const result = await run(
      `INSERT INTO appointments (donor_id, center_id, slot_date, slot_time) VALUES (?, ?, ?, ?)`,
      [req.user.id, center.id, slot_date, slot_time]
    );
    await notify(req.user.id, {
      type: 'APPOINTMENT',
      title: `Appointment booked: ${slot_date} at ${slot_time}`,
      body: `${center.name}, ${center.address}. Bring an ID card, eat and drink before you come.`,
      link: '#donorAppointmentsSection',
      dedupeKey: `appt-booked-${result.id}`
    });
    await logAudit(req.user.nom, req.user.role, 'APPOINTMENT_BOOKED', `Booked ${slot_date} ${slot_time} at ${center.name}`);
    return res.status(201).json({ success: true, message: `Appointment booked at ${center.name} on ${slot_date} at ${slot_time}.` });
  } catch (err) {
    console.error('bookAppointment error:', err);
    return res.status(500).json({ success: false, message: 'Failed to book appointment.' });
  }
}

// POST /donor/appointments/:id/cancel
async function cancelAppointment(req, res) {
  try {
    const appt = await get(`SELECT * FROM appointments WHERE id = ? AND donor_id = ?`, [req.params.id, req.user.id]);
    if (!appt || appt.statut !== 'BOOKED') return res.status(404).json({ success: false, message: 'Appointment not found.' });
    await run(`UPDATE appointments SET statut = 'CANCELLED' WHERE id = ?`, [appt.id]);
    return res.json({ success: true, message: 'Appointment cancelled. The slot is free for another donor.' });
  } catch (err) {
    console.error('cancelAppointment error:', err);
    return res.status(500).json({ success: false, message: 'Failed to cancel appointment.' });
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
      const eligibility = await eligibilityFor(req.user);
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

// =========================================================================
// ADMIN MODERATION (C-12) & AUDIT EXPORT (M-06)
// =========================================================================

async function getModerationQueue(req, res) {
  try {
    const items = await all(
      `SELECT cr.id, cr.patient_name, cr.groupe_sanguin, cr.hospital_name, cr.ville, cr.statut, cr.report_count,
              cr.closed_reason, cr.notes, cr.created_at, u.nom AS requester_name, u.email AS requester_email,
              (SELECT group_concat(reason, ', ') FROM community_reports r WHERE r.request_id = cr.id) AS reasons
         FROM community_requests cr JOIN users u ON cr.requester_id = u.id
        WHERE cr.report_count > 0 OR cr.statut = 'SUSPENDUE'
        ORDER BY CASE cr.statut WHEN 'SUSPENDUE' THEN 1 ELSE 2 END, cr.report_count DESC`
    );
    return res.json({ success: true, items });
  } catch (err) {
    console.error('getModerationQueue error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load moderation queue.' });
  }
}

async function moderateCommunityRequest(req, res) {
  try {
    const { action } = req.body; // 'RESTORE' | 'REMOVE'
    const item = await get('SELECT * FROM community_requests WHERE id = ?', [req.params.id]);
    if (!item) return res.status(404).json({ success: false, message: 'Request not found.' });

    if (action === 'RESTORE') {
      const future = new Date(item.date_limite) > new Date();
      await run(
        `UPDATE community_requests SET statut = ?, report_count = 0, closed_reason = ? WHERE id = ?`,
        [future ? 'OUVERTE' : 'EXPIREE', future ? null : 'Deadline passed', item.id]
      );
      await run(`DELETE FROM community_reports WHERE request_id = ?`, [item.id]);
    } else {
      await run(`UPDATE community_requests SET statut = 'ANNULEE', closed_reason = 'Removed by moderation' WHERE id = ?`, [item.id]);
      await notify(item.requester_id, {
        type: 'MODERATION',
        title: 'Your community request was removed',
        body: 'It was reported by several members. Contact support if this is a mistake.',
        dedupeKey: `moderation-removed-${item.id}`
      });
    }
    await logAudit(req.user.nom, req.user.role, action === 'RESTORE' ? 'COMMUNITY_REQUEST_RESTORED' : 'COMMUNITY_REQUEST_REMOVED',
      `Moderated community request #${item.id}`);
    return res.json({ success: true, message: action === 'RESTORE' ? 'Request restored.' : 'Request removed.' });
  } catch (err) {
    console.error('moderateCommunityRequest error:', err);
    return res.status(500).json({ success: false, message: 'Moderation failed.' });
  }
}

async function exportAuditCsv(req, res) {
  try {
    const rows = await all(`SELECT id, created_at, actor_name, actor_role, action, details FROM audit_logs ORDER BY id ASC`);
    const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = ['id,created_at,actor_name,actor_role,action,details']
      .concat(rows.map(r => [r.id, r.created_at, r.actor_name, r.actor_role, r.action, r.details].map(esc).join(',')))
      .join('\n');
    await logAudit(req.user.nom, req.user.role, 'AUDIT_EXPORTED', `Exported ${rows.length} audit entries (CNDP)`);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="bloodlink-audit-${localDateStr()}.csv"`);
    return res.send('﻿' + csv);
  } catch (err) {
    console.error('exportAuditCsv error:', err);
    return res.status(500).json({ success: false, message: 'Export failed.' });
  }
}

// =========================================================================
// NOTIFICATIONS (all roles)
// =========================================================================
const notifStore = require('../services/notify');

async function getNotifications(req, res) {
  try {
    const items = await notifStore.listForUser(req.user.id);
    const unread = await notifStore.unreadCount(req.user.id);
    return res.json({ success: true, items, unread });
  } catch (err) {
    console.error('getNotifications error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load notifications.' });
  }
}

async function markNotificationsRead(req, res) {
  try {
    await notifStore.markAllRead(req.user.id);
    return res.json({ success: true });
  } catch (err) {
    console.error('markNotificationsRead error:', err);
    return res.status(500).json({ success: false, message: 'Failed to update notifications.' });
  }
}

module.exports = {
  verifyCommunityRequest,
  getPushKey,
  subscribePush,
  unsubscribePush,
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
  rejectCenter,
  confirmCommunityResponse,
  markCommunityIneligible,
  lookupDonor,
  recordWalkInDonation,
  markNoShow,
  submitPrecheck,
  updateSharePrefs,
  getCenterSlots,
  bookAppointment,
  cancelAppointment,
  getModerationQueue,
  moderateCommunityRequest,
  exportAuditCsv,
  getNotifications,
  markNotificationsRead,
  getPublicConfig
};

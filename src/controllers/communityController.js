const { get, run, all, logAudit } = require('../config/db');
const { BLOOD_TYPES, CAN_RECEIVE_FROM } = require('../utils/eligibility');
const { proximity } = require('../utils/geo');
const { findMatchingDonors } = require('../services/matching');
const { eligibilityFor } = require('../services/donorStats');
const { notify, notifyMany } = require('../services/notify');

// =========================================================================
// COMMUNITY (PEER-TO-PEER) BLOOD REQUESTS
// Every authenticated user is on the same level: a donor, a center agent or an admin
// can publish a request for a patient, and every compatible, eligible donor can answer.
//
// Medical compliance (PLANNING §7):
//  - M-02: a request is linked to a VERIFIED transfusion center / hospital blood bank,
//          because blood is collected there, never at the patient's bedside.
//  - M-03: the requester can only say "the donor arrived"; the donation itself is
//          confirmed by the center agent (see platformController.confirmCommunityResponse).
// =========================================================================

const URGENCY_LEVELS = ['Critical', 'High', 'Standard'];
const RELATIONS = ['SELF', 'FAMILY', 'FRIEND', 'OTHER'];
const MAX_OPEN_REQUESTS_PER_USER = 3; // anti-spam (cahier §14)
const REPORTS_BEFORE_SUSPENSION = 3;

function isCompatible(donorType, neededType) {
  return Boolean(donorType) && (CAN_RECEIVE_FROM[neededType] || []).includes(donorType);
}

// Requests whose deadline has passed are closed automatically (R-03).
async function expireOverdueRequests() {
  await run(
    `UPDATE community_requests
        SET statut = 'EXPIREE', closed_reason = 'Deadline passed'
      WHERE statut = 'OUVERTE'
        AND date_limite GLOB '[0-9][0-9][0-9][0-9]-*'
        AND datetime(date_limite) < datetime('now', 'localtime')`
  );
}

async function loadResponseCounts(requestId) {
  const row = await get(
    `SELECT
        SUM(CASE WHEN statut = 'ACCEPTED' THEN 1 ELSE 0 END) AS accepted,
        SUM(CASE WHEN statut = 'ARRIVED'  THEN 1 ELSE 0 END) AS arrived,
        SUM(CASE WHEN statut = 'DONATED'  THEN 1 ELSE 0 END) AS donated
       FROM community_responses WHERE request_id = ?`,
    [requestId]
  );
  return {
    acceptedCount: (row.accepted || 0) + (row.arrived || 0),
    arrivedCount: row.arrived || 0,
    donatedCount: row.donated || 0
  };
}

// Where the donor must go: the collection center (fallback: the hospital city)
function targetOf(r) {
  return {
    groupe_sanguin: r.groupe_sanguin,
    ville: r.center_ville || r.ville,
    latitude: r.center_latitude ?? r.latitude,
    longitude: r.center_longitude ?? r.longitude
  };
}

const REQUEST_WITH_CENTER = `
  SELECT cr.*, u.nom AS requester_name,
         bc.name AS center_name, bc.address AS center_address, bc.ville AS center_ville,
         bc.phone AS center_phone, bc.opening_hours AS center_hours,
         bc.latitude AS center_latitude, bc.longitude AS center_longitude
    FROM community_requests cr
    JOIN users u ON cr.requester_id = u.id
    LEFT JOIN blood_centers bc ON cr.center_id = bc.id`;

// -------------------------------------------------------------------------
// GET /api/community/centers — verified collection centers to choose from (M-02)
// -------------------------------------------------------------------------
async function listCenters(req, res) {
  try {
    const centers = await all(
      `SELECT id, name, ville, address, phone, opening_hours, latitude, longitude
         FROM blood_centers WHERE status = 'VERIFIED' ORDER BY ville, name`
    );
    return res.json({ success: true, centers });
  } catch (err) {
    console.error('community listCenters error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load centers.' });
  }
}

// -------------------------------------------------------------------------
// GET /api/community/feed — open requests from other users
// -------------------------------------------------------------------------
async function getFeed(req, res) {
  try {
    await expireOverdueRequests();
    const user = req.user;
    const { scope = 'all' } = req.query; // 'all' | 'compatible'

    const rows = await all(
      `${REQUEST_WITH_CENTER}
        WHERE cr.statut = 'OUVERTE' AND cr.requester_id != ?
        ORDER BY CASE cr.urgence WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 ELSE 3 END, cr.verified_at IS NULL, cr.created_at DESC`,
      [user.id]
    );

    const myResponses = await all(`SELECT request_id, statut FROM community_responses WHERE donor_id = ?`, [user.id]);
    const respMap = Object.fromEntries(myResponses.map(r => [r.request_id, r.statut]));

    const feed = [];
    for (const r of rows) {
      const compatible = isCompatible(user.groupe_sanguin, r.groupe_sanguin);
      if (scope === 'compatible' && !compatible) continue;
      const { nearby, distance_km } = proximity(user, targetOf(r));
      const counts = await loadResponseCounts(r.id);
      const myResponse = respMap[r.id] || null;
      const canSeeContact = ['ACCEPTED', 'ARRIVED', 'DONATED'].includes(myResponse);

      feed.push({
        id: r.id,
        patient_name: r.patient_name,
        relation: r.relation,
        groupe_sanguin: r.groupe_sanguin,
        unites_demandees: r.unites_demandees,
        urgence: r.urgence,
        hospital_name: r.hospital_name,
        ville: r.ville,
        center_name: r.center_name,
        center_address: r.center_address,
        center_ville: r.center_ville,
        center_hours: r.center_hours,
        verified_at: r.verified_at,
        verified_by: r.verified_by,
        date_limite: r.date_limite,
        notes: r.notes,
        created_at: r.created_at,
        requester_name: r.requester_name,
        // The phone number is only revealed to donors who accepted (Law 09-08).
        contact_phone: canSeeContact ? r.contact_phone : null,
        compatible,
        nearby,
        distance_km,
        my_response: myResponse,
        ...counts
      });
    }

    return res.json({ success: true, feed });
  } catch (err) {
    console.error('community getFeed error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load community requests.' });
  }
}

// -------------------------------------------------------------------------
// GET /api/community/mine — requests I published + who answered
// -------------------------------------------------------------------------
async function getMyRequests(req, res) {
  try {
    await expireOverdueRequests();
    const requests = await all(
      `${REQUEST_WITH_CENTER}
        WHERE cr.requester_id = ?
        ORDER BY CASE cr.statut WHEN 'OUVERTE' THEN 1 ELSE 2 END, cr.created_at DESC`,
      [req.user.id]
    );

    for (const r of requests) {
      r.donors = await all(
        `SELECT cr.id AS response_id, cr.statut, cr.responded_at,
                u.nom, u.groupe_sanguin, u.telephone, u.ville
           FROM community_responses cr
           JOIN users u ON cr.donor_id = u.id
          WHERE cr.request_id = ? AND cr.statut IN ('ACCEPTED', 'ARRIVED', 'DONATED', 'INELIGIBLE')
          ORDER BY cr.responded_at DESC`,
        [r.id]
      );
      Object.assign(r, await loadResponseCounts(r.id));
    }

    return res.json({ success: true, requests });
  } catch (err) {
    console.error('community getMyRequests error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load your requests.' });
  }
}

// -------------------------------------------------------------------------
// POST /api/community — publish a request (any role)
// -------------------------------------------------------------------------
async function createRequest(req, res) {
  try {
    const {
      patient_name,
      relation = 'SELF',
      groupe_sanguin,
      unites_demandees = 1,
      urgence = 'High',
      hospital_name,
      center_id,
      contact_phone,
      date_limite,
      notes = ''
    } = req.body;

    const bloodType = (groupe_sanguin || '').toUpperCase();
    if (!BLOOD_TYPES.includes(bloodType)) {
      return res.status(400).json({ success: false, message: 'Please select the blood type the patient needs.' });
    }
    if (!patient_name || !patient_name.trim() || !hospital_name || !hospital_name.trim()) {
      return res.status(400).json({ success: false, message: 'Patient name and hospital are required.' });
    }
    const center = await get(`SELECT * FROM blood_centers WHERE id = ? AND status = 'VERIFIED'`, [center_id]);
    if (!center) {
      return res.status(400).json({
        success: false,
        message: 'Please choose the transfusion center / blood bank where donors should go (blood is collected there, not at the bedside).'
      });
    }
    const phone = (contact_phone || req.user.telephone || '').trim();
    if (!/^[+0-9 ()-]{8,20}$/.test(phone)) {
      return res.status(400).json({ success: false, message: 'A valid contact phone number is required so donors can reach you.' });
    }
    const units = parseInt(unites_demandees, 10);
    if (Number.isNaN(units) || units < 1 || units > 10) {
      return res.status(400).json({ success: false, message: 'Units needed must be between 1 and 10.' });
    }
    if (!date_limite || Number.isNaN(new Date(date_limite).getTime()) || new Date(date_limite) <= new Date()) {
      return res.status(400).json({ success: false, message: 'Please choose a deadline in the future.' });
    }
    if (/\b(dh|mad|dirham|argent|money|pay|payer|virement|transfer)\b/i.test(String(notes))) {
      return res.status(400).json({
        success: false,
        message: 'Blood donation is free in Morocco (Law 03-94). Requests must not mention money or payment.'
      });
    }

    const openCount = await get(
      `SELECT COUNT(*) AS count FROM community_requests WHERE requester_id = ? AND statut = 'OUVERTE'`,
      [req.user.id]
    );
    if (openCount.count >= MAX_OPEN_REQUESTS_PER_USER) {
      return res.status(429).json({
        success: false,
        message: `You already have ${MAX_OPEN_REQUESTS_PER_USER} open requests. Close one before publishing another.`
      });
    }

    const matched = await findMatchingDonors(
      { groupe_sanguin: bloodType, ville: center.ville, latitude: center.latitude, longitude: center.longitude },
      { excludeUserId: req.user.id }
    );

    const result = await run(
      `INSERT INTO community_requests (requester_id, patient_name, relation, groupe_sanguin, unites_demandees, urgence,
         hospital_name, ville, latitude, longitude, contact_phone, date_limite, notes, notified_count, statut, center_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OUVERTE', ?)`,
      [
        req.user.id,
        patient_name.trim(),
        RELATIONS.includes(relation) ? relation : 'OTHER',
        bloodType,
        units,
        URGENCY_LEVELS.includes(urgence) ? urgence : 'High',
        hospital_name.trim(),
        center.ville,
        center.latitude,
        center.longitude,
        phone,
        date_limite,
        String(notes || '').trim().slice(0, 300),
        matched.length,
        center.id
      ]
    );

    // community.request.created → alert matched donors (C-11, in-app until the notification-service exists)
    await notifyMany(matched.map(m => m.id), () => ({
      type: 'COMMUNITY_ALERT',
      title: `${bloodType} needed for a patient (${urgence})`,
      body: `Donate at ${center.name}, ${center.ville}. Patient at ${hospital_name.trim()}.`,
      link: '#communityFeedList',
      dedupeKey: null
    }));

    await logAudit(
      req.user.nom,
      req.user.role,
      'COMMUNITY_REQUEST_CREATED',
      `Published community ${bloodType} request (${units} units) for ${hospital_name.trim()} via ${center.name}`
    );

    const created = await get('SELECT * FROM community_requests WHERE id = ?', [result.id]);
    return res.status(201).json({
      success: true,
      message: `Request published. ${matched.length} compatible, eligible donor(s) near ${center.name} alerted.`,
      request: created
    });
  } catch (err) {
    console.error('community createRequest error:', err);
    return res.status(500).json({ success: false, message: 'Failed to publish your request.' });
  }
}

// -------------------------------------------------------------------------
// POST /api/community/:id/respond — accept / decline (any compatible user)
// -------------------------------------------------------------------------
async function respondToRequest(req, res) {
  try {
    const { id } = req.params;
    const statut = req.body.action === 'DECLINED' ? 'DECLINED' : 'ACCEPTED';
    const reqItem = await get(`${REQUEST_WITH_CENTER} WHERE cr.id = ?`, [id]);

    if (!reqItem) return res.status(404).json({ success: false, message: 'Request not found.' });
    if (reqItem.requester_id === req.user.id) {
      return res.status(400).json({ success: false, message: 'You cannot answer your own request.' });
    }
    if (reqItem.statut !== 'OUVERTE') {
      return res.status(400).json({ success: false, message: 'This need is already covered or closed. Thank you!' });
    }

    if (statut === 'ACCEPTED') {
      if (!isCompatible(req.user.groupe_sanguin, reqItem.groupe_sanguin)) {
        return res.status(400).json({
          success: false,
          message: `Your blood type (${req.user.groupe_sanguin || 'not set'}) is not compatible with ${reqItem.groupe_sanguin}. Share the request instead!`
        });
      }
      const eligibility = await eligibilityFor(req.user);
      if (!eligibility.eligible) {
        return res.status(400).json({ success: false, message: `Cannot accept: ${eligibility.reasons.join(' ')}` });
      }
    }

    const existing = await get(
      'SELECT id, statut FROM community_responses WHERE request_id = ? AND donor_id = ?',
      [id, req.user.id]
    );
    if (existing && ['DONATED', 'ARRIVED'].includes(existing.statut)) {
      return res.status(400).json({ success: false, message: 'You are already checked in for this request.' });
    }
    if (existing) {
      await run(
        'UPDATE community_responses SET statut = ?, responded_at = CURRENT_TIMESTAMP WHERE id = ?',
        [statut, existing.id]
      );
    } else {
      await run(
        'INSERT INTO community_responses (request_id, donor_id, statut) VALUES (?, ?, ?)',
        [id, req.user.id, statut]
      );
    }

    if (statut === 'ACCEPTED') {
      await notify(reqItem.requester_id, {
        type: 'COMMUNITY_RESPONSE',
        title: `${req.user.nom} (${req.user.groupe_sanguin}) is coming to donate`,
        body: `For ${reqItem.patient_name} at ${reqItem.center_name}.`,
        link: '#communityMineList',
        dedupeKey: `community-accept-${id}-${req.user.id}`
      });
    }

    await logAudit(
      req.user.nom,
      req.user.role,
      statut === 'ACCEPTED' ? 'COMMUNITY_ACCEPTED' : 'COMMUNITY_DECLINED',
      `${req.user.nom} ${statut.toLowerCase()} community ${reqItem.groupe_sanguin} request #${reqItem.id}`
    );

    return res.json({
      success: true,
      statut,
      contact_phone: statut === 'ACCEPTED' ? reqItem.contact_phone : null,
      message: statut === 'ACCEPTED'
        ? `Thank you! Go to ${reqItem.center_name} (${reqItem.center_address}), say it is for patient ${reqItem.patient_name} at ${reqItem.hospital_name}. Family contact: ${reqItem.contact_phone}. The center's physician will confirm you can donate.`
        : 'Declined. This request will no longer be highlighted for you.'
    });
  } catch (err) {
    console.error('community respondToRequest error:', err);
    return res.status(500).json({ success: false, message: 'Failed to record your answer.' });
  }
}

async function loadOwnedRequest(req, res) {
  const reqItem = await get('SELECT * FROM community_requests WHERE id = ?', [req.params.id]);
  if (!reqItem) {
    res.status(404).json({ success: false, message: 'Request not found.' });
    return null;
  }
  // Same level for everyone: only the author manages a request. ADMIN keeps a moderation right.
  if (reqItem.requester_id !== req.user.id && req.user.role !== 'ADMIN') {
    res.status(403).json({ success: false, message: 'Only the author of this request can manage it.' });
    return null;
  }
  return reqItem;
}

// -------------------------------------------------------------------------
// POST /api/community/:id/responses/:responseId/arrived — author signals arrival
// (not a medical confirmation: the center agent confirms the donation, M-03)
// -------------------------------------------------------------------------
async function markArrived(req, res) {
  try {
    const reqItem = await loadOwnedRequest(req, res);
    if (!reqItem) return;

    const resp = await get(
      `SELECT cr.*, u.nom AS donor_name FROM community_responses cr JOIN users u ON cr.donor_id = u.id
        WHERE cr.id = ? AND cr.request_id = ?`,
      [req.params.responseId, reqItem.id]
    );
    if (!resp) return res.status(404).json({ success: false, message: 'Donor answer not found.' });
    if (resp.statut !== 'ACCEPTED') {
      return res.status(400).json({ success: false, message: 'Only a donor who accepted can be marked as arrived.' });
    }

    await run(`UPDATE community_responses SET statut = 'ARRIVED' WHERE id = ?`, [resp.id]);
    await logAudit(req.user.nom, req.user.role, 'COMMUNITY_DONOR_ARRIVED',
      `${resp.donor_name} marked as arrived for community request #${reqItem.id}`);

    return res.json({
      success: true,
      message: `${resp.donor_name} marked as arrived. The center will confirm the donation after the medical check.`
    });
  } catch (err) {
    console.error('community markArrived error:', err);
    return res.status(500).json({ success: false, message: 'Failed to update donor status.' });
  }
}

// -------------------------------------------------------------------------
// POST /api/community/:id/close — author closes (fulfilled / cancelled)
// -------------------------------------------------------------------------
async function closeRequest(req, res) {
  try {
    const reqItem = await loadOwnedRequest(req, res);
    if (!reqItem) return;
    if (reqItem.statut !== 'OUVERTE') {
      return res.status(400).json({ success: false, message: 'This request is already closed.' });
    }

    const fulfilled = req.body.reason === 'FULFILLED';
    await run(
      `UPDATE community_requests SET statut = ?, closed_reason = ? WHERE id = ?`,
      [fulfilled ? 'COUVERTE' : 'ANNULEE', fulfilled ? 'Need covered' : 'Cancelled by author', reqItem.id]
    );

    const coming = await all(
      `SELECT donor_id FROM community_responses WHERE request_id = ? AND statut IN ('ACCEPTED', 'ARRIVED')`,
      [reqItem.id]
    );
    await notifyMany(coming.map(c => c.donor_id), donorId => ({
      type: 'COMMUNITY_CLOSED',
      title: fulfilled ? 'Need covered — thank you!' : 'A request you accepted was cancelled',
      body: `${reqItem.groupe_sanguin} request for ${reqItem.patient_name} is closed. No need to go.`,
      link: '#communityFeedList',
      dedupeKey: `community-closed-${reqItem.id}-${donorId}`
    }));

    await logAudit(req.user.nom, req.user.role, 'COMMUNITY_REQUEST_CLOSED',
      `Closed community request #${reqItem.id} (${fulfilled ? 'covered' : 'cancelled'})`);

    return res.json({ success: true, message: fulfilled ? 'Marked as covered. Thank you!' : 'Request cancelled.' });
  } catch (err) {
    console.error('community closeRequest error:', err);
    return res.status(500).json({ success: false, message: 'Failed to close request.' });
  }
}

// -------------------------------------------------------------------------
// POST /api/community/:id/report — any user flags a fake / spam request
// -------------------------------------------------------------------------
async function reportRequest(req, res) {
  try {
    const reqItem = await get('SELECT * FROM community_requests WHERE id = ?', [req.params.id]);
    if (!reqItem) return res.status(404).json({ success: false, message: 'Request not found.' });
    if (reqItem.requester_id === req.user.id) {
      return res.status(400).json({ success: false, message: 'You cannot report your own request.' });
    }

    const already = await get(
      'SELECT id FROM community_reports WHERE request_id = ? AND reporter_id = ?',
      [reqItem.id, req.user.id]
    );
    if (already) return res.json({ success: true, message: 'You already reported this request.' });

    const reason = ['FAKE', 'MONEY', 'DUPLICATE', 'OTHER'].includes(req.body.reason) ? req.body.reason : 'OTHER';
    await run(
      'INSERT INTO community_reports (request_id, reporter_id, reason) VALUES (?, ?, ?)',
      [reqItem.id, req.user.id, reason]
    );
    const newCount = reqItem.report_count + 1;
    // A request asking for money is suspended at the first report (Law 03-94: donation is free)
    const suspend = reqItem.statut === 'OUVERTE' && (newCount >= REPORTS_BEFORE_SUSPENSION || reason === 'MONEY');
    await run(
      `UPDATE community_requests SET report_count = ?, statut = ?, closed_reason = COALESCE(?, closed_reason) WHERE id = ?`,
      [newCount, suspend ? 'SUSPENDUE' : reqItem.statut,
        suspend ? (reason === 'MONEY' ? 'Suspended: reported as asking for money' : 'Suspended after community reports') : null,
        reqItem.id]
    );
    if (suspend) {
      const admins = await all(`SELECT id FROM users WHERE role = 'ADMIN'`);
      await notifyMany(admins.map(a => a.id), adminId => ({
        type: 'MODERATION',
        title: `Community request #${reqItem.id} suspended`,
        body: `${newCount} report(s), last reason: ${reason}. Review it in the moderation queue.`,
        link: '#adminModerationSection',
        dedupeKey: `moderation-${reqItem.id}-${adminId}`
      }));
    }
    await logAudit(req.user.nom, req.user.role, 'COMMUNITY_REQUEST_REPORTED',
      `Reported community request #${reqItem.id} (${reason}, ${newCount} report(s))`);

    return res.json({ success: true, message: 'Thank you, the request has been reported for review.' });
  } catch (err) {
    console.error('community reportRequest error:', err);
    return res.status(500).json({ success: false, message: 'Failed to report request.' });
  }
}

// -------------------------------------------------------------------------
// GET /api/community/public — anonymous, shareable list (R-04)
// -------------------------------------------------------------------------
async function getPublicRequests(req, res) {
  try {
    await expireOverdueRequests();
    const rows = await all(
      `SELECT cr.id, cr.groupe_sanguin, cr.unites_demandees, cr.urgence, cr.ville, cr.date_limite, cr.created_at, cr.verified_at,
              bc.name AS center_name
         FROM community_requests cr LEFT JOIN blood_centers bc ON cr.center_id = bc.id
        WHERE cr.statut = 'OUVERTE'
        ORDER BY CASE cr.urgence WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 ELSE 3 END, cr.created_at DESC
        LIMIT 20`
    );
    return res.json({ success: true, requests: rows });
  } catch (err) {
    console.error('community getPublicRequests error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load public requests.' });
  }
}

module.exports = {
  listCenters,
  getFeed,
  getMyRequests,
  createRequest,
  respondToRequest,
  markArrived,
  closeRequest,
  reportRequest,
  getPublicRequests,
  loadResponseCounts
};

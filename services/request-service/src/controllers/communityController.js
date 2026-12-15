const { BLOOD_TYPES, isCompatible, proximity, withFallback } = require('@bloodlink/shared');

// =========================================================================
// COMMUNITY (PEER-TO-PEER) BLOOD REQUESTS
// Every authenticated user is on the same level: a donor, a center agent or an admin can publish
// a request for a patient, and every compatible, eligible donor can answer.
//  - M-02: a request is linked to a VERIFIED transfusion center (blood is collected there, never at the bedside).
//  - M-03: the requester only says "the donor arrived"; the donation is confirmed by the center agent.
// =========================================================================
const URGENCY_LEVELS = ['Critical', 'High', 'Standard'];
const RELATIONS = ['SELF', 'FAMILY', 'FRIEND', 'OTHER'];
const MAX_OPEN_REQUESTS_PER_USER = 3; // anti-spam (cahier §14)
const REPORTS_BEFORE_SUSPENSION = 3;

module.exports = function communityController(ctx, dir, helpers) {
  const { expireOverdue, loadResponseCounts, targetOf } = helpers;

  // GET /api/community/feed?scope=all|compatible
  async function getFeed(req, res) {
    await expireOverdue();
    const scope = req.query.scope === 'compatible' ? 'compatible' : 'all';
    const me = await withFallback(dir.donor(req.user.id, req.correlationId), null, 'donor profile for feed');
    const profile = (me && me.profile) || {};
    const rows = await ctx.all(
      `SELECT * FROM community_requests WHERE statut = 'OUVERTE' AND requester_id != ?
        ORDER BY CASE urgence WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 ELSE 3 END, verified_at IS NULL, created_at DESC`,
      [req.user.id]
    );
    const mine = await ctx.all(`SELECT request_id, statut FROM community_responses WHERE donor_id = ?`, [req.user.id]);
    const respMap = Object.fromEntries(mine.map(r => [r.request_id, r.statut]));

    const feed = [];
    for (const r of rows) {
      const compatible = isCompatible(profile.groupe_sanguin, r.groupe_sanguin);
      if (scope === 'compatible' && !compatible) continue;
      const { nearby, distance_km } = proximity(profile, targetOf(r));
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
        ...(await loadResponseCounts(r.id))
      });
    }
    return res.json({ success: true, feed });
  }

  // GET /api/community/mine — requests I published + who answered
  async function getMine(req, res) {
    await expireOverdue();
    const requests = await ctx.all(
      `SELECT * FROM community_requests WHERE requester_id = ?
        ORDER BY CASE statut WHEN 'OUVERTE' THEN 1 ELSE 2 END, created_at DESC`,
      [req.user.id]
    );
    for (const r of requests) {
      delete r.requester_email;
      r.donors = await ctx.all(
        `SELECT id AS response_id, statut, responded_at, donor_name AS nom, donor_group AS groupe_sanguin,
                donor_phone AS telephone, donor_city AS ville
           FROM community_responses
          WHERE request_id = ? AND statut IN ('ACCEPTED', 'ARRIVED', 'DONATED', 'INELIGIBLE')
          ORDER BY responded_at DESC`,
        [r.id]
      );
      Object.assign(r, await loadResponseCounts(r.id));
    }
    return res.json({ success: true, requests });
  }

  // POST /api/community — publish a request (any role)
  async function createRequest(req, res) {
    const {
      patient_name, relation = 'SELF', groupe_sanguin, unites_demandees = 1, urgence = 'High',
      hospital_name, center_id, contact_phone, date_limite, notes = ''
    } = req.body || {};
    const bloodType = String(groupe_sanguin || '').toUpperCase();
    if (!BLOOD_TYPES.includes(bloodType)) {
      return res.status(400).json({ success: false, message: 'Please select the blood type the patient needs.' });
    }
    if (typeof patient_name !== 'string' || !patient_name.trim() || typeof hospital_name !== 'string' || !hospital_name.trim() ||
        patient_name.length > 100 || hospital_name.length > 150) {
      return res.status(400).json({ success: false, message: 'Patient name and hospital are required.' });
    }
    const center = await dir.center(center_id, req.correlationId);
    if (!center || center.status !== 'VERIFIED') {
      return res.status(400).json({
        success: false,
        message: 'Please choose the transfusion center / blood bank where donors should go (blood is collected there, not at the bedside).'
      });
    }
    let fallbackPhone = '';
    if (!contact_phone) {
      const me = await withFallback(dir.donor(req.user.id, req.correlationId), null);
      fallbackPhone = (me && me.profile && me.profile.telephone) || '';
    }
    const phone = String(contact_phone || fallbackPhone || '').trim();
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
    const open = await ctx.get(`SELECT COUNT(*) AS n FROM community_requests WHERE requester_id = ? AND statut = 'OUVERTE'`, [req.user.id]);
    if (open.n >= MAX_OPEN_REQUESTS_PER_USER) {
      return res.status(429).json({
        success: false,
        message: `You already have ${MAX_OPEN_REQUESTS_PER_USER} open requests. Close one before publishing another.`
      });
    }

    // matching-service: compatible + available + eligible + near the collection center
    const matched = await withFallback(
      dir.match({ groupe_sanguin: bloodType, ville: center.ville, latitude: center.latitude, longitude: center.longitude, excludeUserId: req.user.id }, req.correlationId),
      [],
      'matching'
    );

    const result = await ctx.run(
      `INSERT INTO community_requests (requester_id, requester_name, requester_email, patient_name, relation, groupe_sanguin,
         unites_demandees, urgence, hospital_name, ville, latitude, longitude, contact_phone, date_limite, notes, notified_count,
         statut, center_id, center_name, center_address, center_ville, center_phone, center_hours, center_latitude, center_longitude)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OUVERTE', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, req.user.nom, req.user.email || null, patient_name.trim(), RELATIONS.includes(relation) ? relation : 'OTHER',
        bloodType, units, URGENCY_LEVELS.includes(urgence) ? urgence : 'High', hospital_name.trim(), center.ville,
        center.latitude, center.longitude, phone, date_limite, String(notes || '').trim().slice(0, 300), matched.length,
        center.id, center.name, center.address, center.ville, center.phone, center.opening_hours, center.latitude, center.longitude]
    );

    await ctx.publish('donors.matched', {
      kind: 'COMMUNITY',
      requestId: result.id,
      donorIds: matched.map(m => m.id),
      groupe_sanguin: bloodType,
      urgence: URGENCY_LEVELS.includes(urgence) ? urgence : 'High',
      centerName: center.name,
      centerVille: center.ville,
      hospitalName: hospital_name.trim()
    }, { correlationId: req.correlationId });
    ctx.audit(req.user, 'COMMUNITY_REQUEST_CREATED',
      `Published community ${bloodType} request (${units} units) for ${hospital_name.trim()} via ${center.name}`, req.correlationId);

    const created = await ctx.get('SELECT * FROM community_requests WHERE id = ?', [result.id]);
    delete created.requester_email;
    return res.status(201).json({
      success: true,
      message: `Request published. ${matched.length} compatible, eligible donor(s) near ${center.name} alerted.`,
      request: created
    });
  }

  // POST /api/community/:id/respond — accept / decline (any compatible user)
  async function respond(req, res) {
    const id = Number(req.params.id);
    const statut = (req.body || {}).action === 'DECLINED' ? 'DECLINED' : 'ACCEPTED';
    const reqItem = await ctx.get('SELECT * FROM community_requests WHERE id = ?', [id]);
    if (!reqItem) return res.status(404).json({ success: false, message: 'Request not found.' });
    if (reqItem.requester_id === req.user.id) {
      return res.status(400).json({ success: false, message: 'You cannot answer your own request.' });
    }
    if (reqItem.statut !== 'OUVERTE') {
      return res.status(400).json({ success: false, message: 'This need is already covered or closed. Thank you!' });
    }

    const me = await dir.donor(req.user.id, req.correlationId);
    const profile = (me && me.profile) || {};
    if (statut === 'ACCEPTED') {
      if (!isCompatible(profile.groupe_sanguin, reqItem.groupe_sanguin)) {
        return res.status(400).json({
          success: false,
          message: `Your blood type (${profile.groupe_sanguin || 'not set'}) is not compatible with ${reqItem.groupe_sanguin}. Share the request instead!`
        });
      }
      if (!me.eligibility.eligible) {
        return res.status(400).json({ success: false, message: `Cannot accept: ${me.eligibility.reasons.join(' ')}` });
      }
    }

    const existing = await ctx.get('SELECT id, statut FROM community_responses WHERE request_id = ? AND donor_id = ?', [id, req.user.id]);
    if (existing && ['DONATED', 'ARRIVED'].includes(existing.statut)) {
      return res.status(400).json({ success: false, message: 'You are already checked in for this request.' });
    }
    const snapshot = [req.user.nom || profile.nom, profile.groupe_sanguin || null, profile.telephone || null, profile.ville || null,
      profile.referral_code || null, profile.precheck_result || null, profile.precheck_at || null];
    if (existing) {
      await ctx.run(
        `UPDATE community_responses SET statut = ?, responded_at = CURRENT_TIMESTAMP, donor_name = ?, donor_group = ?, donor_phone = ?,
           donor_city = ?, donor_code = ?, precheck_result = ?, precheck_at = ? WHERE id = ?`,
        [statut, ...snapshot, existing.id]
      );
    } else {
      await ctx.run(
        `INSERT INTO community_responses (request_id, donor_id, statut, donor_name, donor_group, donor_phone, donor_city, donor_code, precheck_result, precheck_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, req.user.id, statut, ...snapshot]
      );
    }

    await ctx.publish('request.response', {
      kind: 'COMMUNITY',
      requestId: id,
      requesterId: reqItem.requester_id,
      donorId: req.user.id,
      donorName: req.user.nom,
      donorGroup: profile.groupe_sanguin || null,
      statut,
      patientName: reqItem.patient_name,
      centerName: reqItem.center_name
    }, { correlationId: req.correlationId });
    ctx.audit(req.user, statut === 'ACCEPTED' ? 'COMMUNITY_ACCEPTED' : 'COMMUNITY_DECLINED',
      `${req.user.nom} ${statut.toLowerCase()} community ${reqItem.groupe_sanguin} request #${reqItem.id}`, req.correlationId);

    return res.json({
      success: true,
      statut,
      contact_phone: statut === 'ACCEPTED' ? reqItem.contact_phone : null,
      message: statut === 'ACCEPTED'
        ? `Thank you! Go to ${reqItem.center_name} (${reqItem.center_address}), say it is for patient ${reqItem.patient_name} at ${reqItem.hospital_name}. Family contact: ${reqItem.contact_phone}. The center's physician will confirm you can donate.`
        : 'Declined. This request will no longer be highlighted for you.'
    });
  }

  async function loadOwned(req, res) {
    const reqItem = await ctx.get('SELECT * FROM community_requests WHERE id = ?', [req.params.id]);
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

  // POST /api/community/:id/responses/:responseId/arrived — author signals arrival (not a medical confirmation)
  async function markArrived(req, res) {
    const reqItem = await loadOwned(req, res);
    if (!reqItem) return;
    const resp = await ctx.get('SELECT * FROM community_responses WHERE id = ? AND request_id = ?', [req.params.responseId, reqItem.id]);
    if (!resp) return res.status(404).json({ success: false, message: 'Donor answer not found.' });
    if (resp.statut !== 'ACCEPTED') {
      return res.status(400).json({ success: false, message: 'Only a donor who accepted can be marked as arrived.' });
    }
    await ctx.run(`UPDATE community_responses SET statut = 'ARRIVED' WHERE id = ?`, [resp.id]);
    ctx.audit(req.user, 'COMMUNITY_DONOR_ARRIVED', `${resp.donor_name} marked as arrived for community request #${reqItem.id}`, req.correlationId);
    return res.json({
      success: true,
      message: `${resp.donor_name} marked as arrived. The center will confirm the donation after the medical check.`
    });
  }

  // POST /api/community/:id/close — author closes (fulfilled / cancelled)
  async function close(req, res) {
    const reqItem = await loadOwned(req, res);
    if (!reqItem) return;
    if (reqItem.statut !== 'OUVERTE') return res.status(400).json({ success: false, message: 'This request is already closed.' });
    const fulfilled = (req.body || {}).reason === 'FULFILLED';
    await ctx.run(`UPDATE community_requests SET statut = ?, closed_reason = ? WHERE id = ?`, [
      fulfilled ? 'COUVERTE' : 'ANNULEE', fulfilled ? 'Need covered' : 'Cancelled by author', reqItem.id
    ]);
    const coming = await ctx.all(
      `SELECT donor_id FROM community_responses WHERE request_id = ? AND statut IN ('ACCEPTED', 'ARRIVED')`,
      [reqItem.id]
    );
    await ctx.publish('request.closed', {
      kind: 'COMMUNITY',
      requestId: reqItem.id,
      donorIds: coming.map(c => c.donor_id),
      fulfilled,
      groupe_sanguin: reqItem.groupe_sanguin,
      patientName: reqItem.patient_name
    }, { correlationId: req.correlationId });
    ctx.audit(req.user, 'COMMUNITY_REQUEST_CLOSED', `Closed community request #${reqItem.id} (${fulfilled ? 'covered' : 'cancelled'})`, req.correlationId);
    return res.json({ success: true, message: fulfilled ? 'Marked as covered. Thank you!' : 'Request cancelled.' });
  }

  // POST /api/community/:id/report — any user flags a fake / spam request
  async function report(req, res) {
    const reqItem = await ctx.get('SELECT * FROM community_requests WHERE id = ?', [req.params.id]);
    if (!reqItem) return res.status(404).json({ success: false, message: 'Request not found.' });
    if (reqItem.requester_id === req.user.id) {
      return res.status(400).json({ success: false, message: 'You cannot report your own request.' });
    }
    const reason = ['FAKE', 'MONEY', 'DUPLICATE', 'OTHER'].includes((req.body || {}).reason) ? req.body.reason : 'OTHER';
    const inserted = await ctx.run(
      'INSERT OR IGNORE INTO community_reports (request_id, reporter_id, reason) VALUES (?, ?, ?)',
      [reqItem.id, req.user.id, reason]
    );
    if (inserted.changes === 0) return res.json({ success: true, message: 'You already reported this request.' });

    const newCount = reqItem.report_count + 1;
    // A request asking for money is suspended at the first report (Law 03-94: donation is free)
    const suspend = reqItem.statut === 'OUVERTE' && (newCount >= REPORTS_BEFORE_SUSPENSION || reason === 'MONEY');
    await ctx.run(
      `UPDATE community_requests SET report_count = ?, statut = ?, closed_reason = COALESCE(?, closed_reason) WHERE id = ?`,
      [newCount, suspend ? 'SUSPENDUE' : reqItem.statut,
        suspend ? (reason === 'MONEY' ? 'Suspended: reported as asking for money' : 'Suspended after community reports') : null,
        reqItem.id]
    );
    if (suspend) {
      await ctx.publish('request.suspended', { requestId: reqItem.id, reportCount: newCount, reason }, { correlationId: req.correlationId });
    }
    ctx.audit(req.user, 'COMMUNITY_REQUEST_REPORTED', `Reported community request #${reqItem.id} (${reason}, ${newCount} report(s))`, req.correlationId);
    return res.json({ success: true, message: 'Thank you, the request has been reported for review.' });
  }

  // GET /api/community/public — anonymous, shareable list (R-04)
  async function getPublic(req, res) {
    await expireOverdue();
    const requests = await ctx.all(
      `SELECT id, groupe_sanguin, unites_demandees, urgence, ville, date_limite, created_at, verified_at, center_name
         FROM community_requests WHERE statut = 'OUVERTE'
        ORDER BY CASE urgence WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 ELSE 3 END, created_at DESC LIMIT 20`
    );
    return res.json({ success: true, requests });
  }

  return { getFeed, getMine, createRequest, respond, markArrived, close, report, getPublic };
};

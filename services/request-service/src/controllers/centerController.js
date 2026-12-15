const { clients, BLOOD_TYPES, CAN_RECEIVE_FROM, proximity, withFallback } = require('@bloodlink/shared');

/**
 * Urgent requests published by centers (UC3), donor answers to them (UC4),
 * on-site confirmations (UC5, M-03), "Verified by the center" badge, and admin moderation (C-12).
 * Recording a donation is delegated to donor-service (owner of donations), which publishes
 * donation.confirmed -> inventory-service adds the bag to the stock.
 */
module.exports = function centerController(ctx, dir, helpers) {
  const { loadResponseCounts } = helpers;
  const centerOf = req => req.user.center_id || 1;

  /** Asks donor-service to record the donation. Returns null (and answers) when it refuses. */
  async function recordDonation(req, res, body) {
    try {
      return await clients.donor.post('/internal/donations', body, { correlationId: req.correlationId, retry: 0 });
    } catch (err) {
      if (err.status && err.status < 500) {
        res.status(err.status).json({ success: false, message: err.message });
        return null;
      }
      throw err;
    }
  }

  // POST /api/platform/center/requests (UC3)
  async function createUrgentRequest(req, res) {
    const centerId = centerOf(req);
    const center = await dir.center(centerId, req.correlationId);
    if (req.user.role === 'CENTER_AGENT' && (!center || center.status !== 'VERIFIED')) {
      return res.status(403).json({ success: false, message: 'Your center is pending National Admin verification (UC6) before publishing alerts.' });
    }
    const { groupe_sanguin, unites_demandees = 2, urgence = 'Critical', date_limite = 'Today, 18:00', notes = '' } = req.body || {};
    const groupe = String(groupe_sanguin || '').toUpperCase();
    if (!BLOOD_TYPES.includes(groupe)) return res.status(400).json({ success: false, message: 'Valid blood type is required.' });

    const matched = await withFallback(
      dir.match({ groupe_sanguin: groupe, ville: center?.ville, latitude: center?.latitude, longitude: center?.longitude }, req.correlationId),
      [],
      'matching'
    );
    const units = Math.max(1, Math.min(50, parseInt(unites_demandees, 10) || 2));
    const level = ['Critical', 'High', 'Standard'].includes(urgence) ? urgence : 'Critical';
    const result = await ctx.run(
      `INSERT INTO urgent_requests (center_id, center_name, center_address, center_ville, center_latitude, center_longitude,
         groupe_sanguin, unites_demandees, urgence, date_limite, notified_count, statut, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OUVERTE', ?)`,
      [centerId, center?.name, center?.address, center?.ville, center?.latitude, center?.longitude, groupe, units, level,
        String(date_limite).slice(0, 40), matched.length, String(notes || '').slice(0, 300)]
    );
    await ctx.publish('donors.matched', {
      kind: 'URGENT',
      requestId: result.id,
      donorIds: matched.map(m => m.id),
      groupe_sanguin: groupe,
      urgence: level,
      centerName: center?.name || 'a center near you',
      centerVille: center?.ville,
      dateLimite: String(date_limite).slice(0, 40)
    }, { correlationId: req.correlationId });
    ctx.audit(req.user, 'REQUEST_CREATED', `Published ${level} ${groupe} request (${units} units) for ${center?.name || 'Center'}`, req.correlationId);

    const created = await ctx.get('SELECT * FROM urgent_requests WHERE id = ?', [result.id]);
    return res.status(201).json({
      success: true,
      message: `Urgent request published. ${matched.length} eligible compatible donor(s) in database notified.`,
      request: created
    });
  }

  // POST /api/platform/donor/alerts/:requestId/respond (UC4)
  async function respondToAlert(req, res) {
    const reqItem = await ctx.get('SELECT * FROM urgent_requests WHERE id = ?', [req.params.requestId]);
    if (!reqItem) return res.status(404).json({ success: false, message: 'Urgent request not found.' });
    if (reqItem.statut !== 'OUVERTE') return res.status(400).json({ success: false, message: 'Need already covered, thank you! (UC4 1a)' });

    const statut = (req.body || {}).action === 'DECLINED' ? 'DECLINED' : 'ACCEPTED';
    const me = await dir.donor(req.user.id, req.correlationId);
    if (!me) return res.status(404).json({ success: false, message: 'Donor profile not found.' });
    if (statut === 'ACCEPTED' && !me.eligibility.eligible) {
      return res.status(400).json({ success: false, message: `Cannot accept alert: ${me.eligibility.reasons.join(' ')}` });
    }
    const { distance_km } = proximity(me.profile, {
      ville: reqItem.center_ville, latitude: reqItem.center_latitude, longitude: reqItem.center_longitude
    });
    await ctx.run(
      `INSERT INTO request_responses (request_id, donor_id, donor_name, donor_group, donor_phone, donor_city, statut, distance_km)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(request_id, donor_id) DO UPDATE SET statut = excluded.statut, responded_at = CURRENT_TIMESTAMP`,
      [reqItem.id, req.user.id, req.user.nom, me.profile.groupe_sanguin, me.profile.telephone, me.profile.ville, statut, distance_km]
    );
    await ctx.publish('request.response', {
      kind: 'URGENT', requestId: reqItem.id, centerId: reqItem.center_id, donorId: req.user.id,
      donorName: req.user.nom, donorGroup: me.profile.groupe_sanguin, statut
    }, { correlationId: req.correlationId });
    ctx.audit(req.user, statut === 'ACCEPTED' ? 'ALERT_ACCEPTED' : 'ALERT_DECLINED',
      `${req.user.nom} (${me.profile.groupe_sanguin}) ${statut.toLowerCase()} ${reqItem.groupe_sanguin} request at ${reqItem.center_name}`, req.correlationId);

    return res.json({
      success: true,
      statut,
      center_name: reqItem.center_name,
      center_address: reqItem.center_address,
      message: statut === 'ACCEPTED'
        ? `Alert accepted! Directions: ${reqItem.center_name} — ${reqItem.center_address}.`
        : 'Alert declined. You will not receive reminders for this request (UC4 2a).'
    });
  }

  // POST /api/platform/center/responses/:responseId/confirm (UC5)
  async function confirmResponse(req, res) {
    const resp = await ctx.get(
      `SELECT rr.*, ur.center_id, ur.groupe_sanguin AS req_blood, ur.unites_demandees
         FROM request_responses rr JOIN urgent_requests ur ON rr.request_id = ur.id WHERE rr.id = ?`,
      [req.params.responseId]
    );
    if (!resp) return res.status(404).json({ success: false, message: 'Donor response not found.' });
    if (req.user.role !== 'ADMIN' && resp.center_id !== centerOf(req)) {
      return res.status(403).json({ success: false, message: 'This request belongs to another center.' });
    }
    if (resp.statut === 'CONFIRMED') return res.status(400).json({ success: false, message: 'Donation already confirmed.' });

    const recorded = await recordDonation(req, res, { donorId: resp.donor_id, centerId: resp.center_id, requestId: resp.request_id });
    if (!recorded) return;
    await ctx.run(`UPDATE request_responses SET statut = 'CONFIRMED' WHERE id = ?`, [resp.id]);
    const confirmed = await ctx.get(`SELECT COUNT(*) AS n FROM request_responses WHERE request_id = ? AND statut = 'CONFIRMED'`, [resp.request_id]);
    if (confirmed.n >= resp.unites_demandees) {
      await ctx.run(`UPDATE urgent_requests SET statut = 'COUVERTE' WHERE id = ?`, [resp.request_id]);
      await ctx.publish('request.closed', { kind: 'URGENT', requestId: resp.request_id, fulfilled: true, donorIds: [] }, { correlationId: req.correlationId });
    }
    ctx.audit(req.user, 'DONATION_CONFIRMED', `Confirmed ${resp.req_blood} donation from ${resp.donor_name}; center stock incremented`, req.correlationId);
    return res.json({ success: true, message: 'Donation confirmed. Center stock incremented and donor eligibility updated.' });
  }

  // POST /api/platform/center/responses/:responseId/ineligible (UC5 2a)
  async function markIneligible(req, res) {
    const resp = await ctx.get(
      `SELECT rr.*, ur.center_id FROM request_responses rr JOIN urgent_requests ur ON rr.request_id = ur.id WHERE rr.id = ?`,
      [req.params.responseId]
    );
    if (!resp) return res.status(404).json({ success: false, message: 'Donor response not found.' });
    if (req.user.role !== 'ADMIN' && resp.center_id !== centerOf(req)) {
      return res.status(403).json({ success: false, message: 'This request belongs to another center.' });
    }
    await ctx.run(`UPDATE request_responses SET statut = 'INELIGIBLE' WHERE id = ?`, [resp.id]);
    ctx.audit(req.user, 'DONOR_INELIGIBLE_ON_SITE', `Marked ${resp.donor_name} as Not Eligible on Site (UC5 2a)`, req.correlationId);
    return res.json({ success: true, message: 'Marked as Not Eligible on Site. Stock and donation history unchanged (UC5 2a).' });
  }

  async function loadCommunityResponse(req, res) {
    const resp = await ctx.get(
      `SELECT r.*, cr.center_id, cr.unites_demandees, cr.requester_id, cr.patient_name, cr.groupe_sanguin AS needed,
              cr.statut AS request_statut
         FROM community_responses r JOIN community_requests cr ON r.request_id = cr.id WHERE r.id = ?`,
      [req.params.responseId]
    );
    if (!resp) {
      res.status(404).json({ success: false, message: 'Donor answer not found.' });
      return null;
    }
    if (req.user.role !== 'ADMIN' && resp.center_id !== centerOf(req)) {
      res.status(403).json({ success: false, message: 'This request is routed to another center.' });
      return null;
    }
    return resp;
  }

  // POST /api/platform/center/community-responses/:responseId/confirm (M-03)
  async function confirmCommunity(req, res) {
    const resp = await loadCommunityResponse(req, res);
    if (!resp) return;
    if (!['ACCEPTED', 'ARRIVED'].includes(resp.statut)) {
      return res.status(400).json({ success: false, message: 'Only an accepted or arrived donor can be confirmed.' });
    }
    const recorded = await recordDonation(req, res, {
      donorId: resp.donor_id, centerId: resp.center_id, communityRequestId: resp.request_id, communityPatient: resp.patient_name
    });
    if (!recorded) return;
    await ctx.run(`UPDATE community_responses SET statut = 'DONATED' WHERE id = ?`, [resp.id]);

    const { donatedCount } = await loadResponseCounts(resp.request_id);
    let message = `${resp.donor_name}'s donation confirmed for patient ${resp.patient_name}. Stock and eligibility updated.`;
    if (donatedCount >= resp.unites_demandees && resp.request_statut === 'OUVERTE') {
      await ctx.run(`UPDATE community_requests SET statut = 'COUVERTE', closed_reason = 'Goal reached' WHERE id = ?`, [resp.request_id]);
      message += ' Goal reached — request closed.';
    }
    await ctx.publish('community.donated', {
      requestId: resp.request_id,
      responseId: resp.id,
      requesterId: resp.requester_id,
      donorId: resp.donor_id,
      donorName: resp.donor_name,
      patientName: resp.patient_name,
      donatedCount,
      needed: resp.unites_demandees
    }, { correlationId: req.correlationId });
    ctx.audit(req.user, 'COMMUNITY_DONATION_CONFIRMED', `Confirmed ${resp.donor_name}'s donation for community request #${resp.request_id}`, req.correlationId);
    return res.json({ success: true, message });
  }

  // POST /api/platform/center/community-responses/:responseId/ineligible
  async function communityIneligible(req, res) {
    const resp = await loadCommunityResponse(req, res);
    if (!resp) return;
    await ctx.run(`UPDATE community_responses SET statut = 'INELIGIBLE' WHERE id = ?`, [resp.id]);
    ctx.audit(req.user, 'DONOR_INELIGIBLE_ON_SITE', `Marked ${resp.donor_name} as Not Eligible on Site for community request #${resp.request_id}`, req.correlationId);
    return res.json({ success: true, message: 'Marked as Not Eligible on Site. No donation recorded.' });
  }

  // POST /api/platform/center/community/:id/verify — "Verified by the center" badge (free anti-fake check)
  async function verifyCommunity(req, res) {
    const request = await ctx.get(`SELECT * FROM community_requests WHERE id = ?`, [req.params.id]);
    if (!request) return res.status(404).json({ success: false, message: 'Community request not found.' });
    if (req.user.role !== 'ADMIN' && request.center_id !== centerOf(req)) {
      return res.status(403).json({ success: false, message: 'This request is routed to another center.' });
    }
    if (request.statut !== 'OUVERTE') return res.status(409).json({ success: false, message: 'Only open requests can be verified.' });
    if (request.verified_at) return res.json({ success: true, message: 'This request is already verified.' });
    const by = request.center_name || req.user.nom;
    await ctx.run(`UPDATE community_requests SET verified_at = CURRENT_TIMESTAMP, verified_by = ? WHERE id = ?`, [by, request.id]);
    await ctx.publish('request.verified', {
      requestId: request.id, requesterId: request.requester_id, verifiedBy: by, patientName: request.patient_name
    }, { correlationId: req.correlationId });
    ctx.audit(req.user, 'COMMUNITY_VERIFIED', `Verified community request #${request.id} (${request.groupe_sanguin} for ${request.patient_name})`, req.correlationId);
    return res.json({ success: true, message: 'Request verified: donors will see the badge.' });
  }

  // GET /api/platform/admin/moderation (C-12)
  async function moderationQueue(req, res) {
    const items = await ctx.all(
      `SELECT cr.id, cr.patient_name, cr.groupe_sanguin, cr.hospital_name, cr.ville, cr.statut, cr.report_count,
              cr.closed_reason, cr.notes, cr.created_at, cr.requester_name, cr.requester_email,
              (SELECT group_concat(reason, ', ') FROM community_reports r WHERE r.request_id = cr.id) AS reasons
         FROM community_requests cr
        WHERE cr.report_count > 0 OR cr.statut = 'SUSPENDUE'
        ORDER BY CASE cr.statut WHEN 'SUSPENDUE' THEN 1 ELSE 2 END, cr.report_count DESC`
    );
    return res.json({ success: true, items });
  }

  // POST /api/platform/admin/moderation/:id { action: RESTORE | REMOVE }
  async function moderate(req, res) {
    const action = (req.body || {}).action === 'RESTORE' ? 'RESTORE' : 'REMOVE';
    const item = await ctx.get('SELECT * FROM community_requests WHERE id = ?', [req.params.id]);
    if (!item) return res.status(404).json({ success: false, message: 'Request not found.' });
    if (action === 'RESTORE') {
      const future = new Date(item.date_limite) > new Date();
      await ctx.run(`UPDATE community_requests SET statut = ?, report_count = 0, closed_reason = ? WHERE id = ?`,
        [future ? 'OUVERTE' : 'EXPIREE', future ? null : 'Deadline passed', item.id]);
      await ctx.run(`DELETE FROM community_reports WHERE request_id = ?`, [item.id]);
    } else {
      await ctx.run(`UPDATE community_requests SET statut = 'ANNULEE', closed_reason = 'Removed by moderation' WHERE id = ?`, [item.id]);
      await ctx.publish('request.removed', { requestId: item.id, requesterId: item.requester_id }, { correlationId: req.correlationId });
    }
    ctx.audit(req.user, action === 'RESTORE' ? 'COMMUNITY_REQUEST_RESTORED' : 'COMMUNITY_REQUEST_REMOVED', `Moderated community request #${item.id}`, req.correlationId);
    return res.json({ success: true, message: action === 'RESTORE' ? 'Request restored.' : 'Request removed.' });
  }

  return {
    createUrgentRequest, respondToAlert, confirmResponse, markIneligible, confirmCommunity, communityIneligible,
    verifyCommunity, moderationQueue, moderate, CAN_RECEIVE_FROM
  };
};

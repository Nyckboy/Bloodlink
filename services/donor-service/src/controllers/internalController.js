const { BLOOD_TYPES } = require('@bloodlink/shared');

/** Service-to-service API of donor-service (never exposed by the gateway). */
module.exports = function internalController(ctx, profiles, donations) {
  const RADII = [5, 10, 20];
  const num = v => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

  // POST /internal/profiles — step 2 of the registration saga (called by auth-service)
  async function createProfile(req, res) {
    const b = req.body || {};
    const groupe = String(b.groupe_sanguin || '').toUpperCase();
    if (!b.user_id || !b.nom || !BLOOD_TYPES.includes(groupe)) {
      return res.status(400).json({ success: false, message: 'user_id, nom and a valid blood type are required.' });
    }
    await ctx.run(
      `INSERT INTO donors (user_id, nom, telephone, groupe_sanguin, date_naissance, sexe, poids, ville, adresse,
                           latitude, longitude, rayon_alerte_km, disponible, dernier_don, referral_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT(user_id) DO NOTHING`,
      [b.user_id, b.nom, b.telephone || '', groupe, b.date_naissance || null,
        ['M', 'F'].includes(b.sexe) ? b.sexe : null, num(b.poids), b.ville || '', b.adresse || '',
        num(b.latitude), num(b.longitude), RADII.includes(Number(b.rayon_alerte_km)) ? Number(b.rayon_alerte_km) : 10,
        b.dernier_don || null, b.referral_code || null]
    );
    await profiles.publishProjection(b.user_id, req.correlationId);
    const donor = await profiles.getProfile(b.user_id);
    return res.status(201).json({ success: true, profile: profiles.present(donor) });
  }

  // GET /internal/profiles/:id — profile + eligibility (used by auth, request services)
  async function getProfile(req, res) {
    const donor = await profiles.getProfile(Number(req.params.id));
    if (!donor) return res.status(404).json({ success: false, message: 'Donor profile not found.' });
    return res.json({ success: true, profile: profiles.present(donor), eligibility: await profiles.eligibilityFor(donor) });
  }

  // PUT /internal/profiles/:id — profile page (forwarded by auth-service)
  async function updateProfile(req, res) {
    const b = req.body || {};
    const id = Number(req.params.id);
    const donor = await profiles.getProfile(id);
    if (!donor) return res.status(404).json({ success: false, message: 'Donor profile not found.' });
    const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : null);
    await ctx.run(
      `UPDATE donors SET
         nom = COALESCE(?, nom), telephone = COALESCE(?, telephone), ville = COALESCE(?, ville),
         adresse = COALESCE(?, adresse), rayon_alerte_km = COALESCE(?, rayon_alerte_km),
         disponible = COALESCE(?, disponible), poids = COALESCE(?, poids), dernier_don = COALESCE(?, dernier_don)
       WHERE user_id = ?`,
      [str(b.nom, 100), str(b.telephone, 20), str(b.ville, 80), str(b.adresse, 200),
        RADII.includes(Number(b.rayon_alerte_km)) ? Number(b.rayon_alerte_km) : null,
        b.disponible !== undefined ? (b.disponible ? 1 : 0) : null,
        b.poids !== undefined && b.poids !== '' ? num(b.poids) : null,
        b.dernier_don !== undefined ? (b.dernier_don || null) : null, id]
    );
    await profiles.publishProjection(id, req.correlationId);
    const updated = await profiles.getProfile(id);
    return res.json({ success: true, profile: profiles.present(updated), eligibility: await profiles.eligibilityFor(updated) });
  }

  // GET /internal/donors/snapshot — lets matching / reward rebuild their read models
  async function snapshot(req, res) {
    const ids = await ctx.all('SELECT user_id FROM donors ORDER BY user_id');
    const donors = [];
    for (const { user_id } of ids) donors.push(await profiles.projection(user_id));
    return res.json({ success: true, donors });
  }

  // POST /internal/donations — called by request-service when a center confirms a donor
  async function recordDonation(req, res) {
    const b = req.body || {};
    try {
      const result = await donations.record({
        donorId: Number(b.donorId),
        centerId: Number(b.centerId),
        requestId: b.requestId || null,
        communityRequestId: b.communityRequestId || null,
        communityPatient: b.communityPatient || null,
        correlationId: req.correlationId
      });
      return res.status(201).json({ success: true, ...result });
    } catch (err) {
      if (err instanceof donations.Refusal) return res.status(err.status).json({ success: false, message: err.message });
      throw err;
    }
  }

  // POST /internal/donations/dispatch — called by inventory-service when bags leave for a hospital
  async function dispatch(req, res) {
    const b = req.body || {};
    const count = Math.max(0, Math.min(100, parseInt(b.count, 10) || 0));
    const hospital = String(b.hospital || '').trim().slice(0, 120);
    if (!count || !hospital) return res.json({ success: true, dispatched: 0 });
    const dispatched = await donations.dispatch({
      centerId: Number(b.centerId), groupe: String(b.groupe_sanguin || ''), count, hospital, correlationId: req.correlationId
    });
    return res.json({ success: true, dispatched });
  }

  // GET /internal/centers/:id/workspace — the donor part of the center dashboard
  async function centerWorkspace(req, res) {
    const centerId = Number(req.params.id);
    const recentDonations = await ctx.all(
      `SELECT d.*, dn.nom AS donor_name FROM donations d LEFT JOIN donors dn ON d.donor_id = dn.user_id
        WHERE d.center_id = ? ORDER BY d.created_at DESC, d.id DESC LIMIT 15`,
      [centerId]
    );
    const appointments = await ctx.all(
      `SELECT a.*, dn.nom AS donor_name, dn.groupe_sanguin, dn.telephone, dn.referral_code, dn.precheck_result, dn.precheck_at
         FROM appointments a JOIN donors dn ON a.donor_id = dn.user_id
        WHERE a.center_id = ? AND a.statut = 'BOOKED' AND a.slot_date >= date('now', 'localtime')
        ORDER BY a.slot_date, a.slot_time LIMIT 30`,
      [centerId]
    );
    return res.json({ success: true, recentDonations, appointments });
  }

  // GET /internal/stats — national KPIs
  async function stats(req, res) {
    const donors = await ctx.get('SELECT COUNT(*) AS n FROM donors');
    const recent = await ctx.get(`SELECT COUNT(*) AS n FROM donors WHERE created_at >= datetime('now', '-30 days')`);
    const donationsRow = await ctx.get(`SELECT COUNT(*) AS n FROM donations WHERE statut = 'CONFIRMED'`);
    return res.json({ success: true, donors: donors.n, newDonors30d: recent.n, donations: donationsRow.n });
  }

  return { createProfile, getProfile, updateProfile, snapshot, recordDonation, dispatch, centerWorkspace, stats };
};

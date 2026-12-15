const { safeJson } = require('@bloodlink/shared');

/** Center agent actions on donors: card / QR check-in, walk-in donation, no-show. */
module.exports = function centerController(ctx, profiles, donations) {
  const centerOf = req => req.user.center_id || 1;

  // GET /center/donors/lookup?code=BL00001 — donor card / QR check-in (F-05)
  async function lookupDonor(req, res) {
    const code = String(req.query.code || '').trim().toUpperCase().slice(0, 20);
    const donor = await ctx.get(`SELECT * FROM donors WHERE upper(referral_code) = ?`, [code]);
    if (!donor) return res.status(404).json({ success: false, message: `No donor found with code ${code}.` });
    const eligibility = await profiles.eligibilityFor(donor);
    const appointment = await ctx.get(
      `SELECT * FROM appointments WHERE donor_id = ? AND center_id = ? AND statut = 'BOOKED' ORDER BY slot_date, slot_time LIMIT 1`,
      [donor.user_id, centerOf(req)]
    );
    return res.json({
      success: true,
      donor: {
        id: donor.user_id,
        nom: donor.nom,
        groupe_sanguin: donor.groupe_sanguin,
        sexe: donor.sexe,
        date_naissance: donor.date_naissance,
        poids: donor.poids,
        dernier_don: donor.dernier_don,
        ville: donor.ville,
        telephone: donor.telephone,
        referral_code: donor.referral_code,
        precheck_at: donor.precheck_at,
        precheck_result: donor.precheck_result,
        precheck_flags: safeJson(donor.precheck_flags, [])
      },
      eligibility,
      appointment
    });
  }

  // POST /center/donors/:donorId/donate — walk-in or appointment check-in (F-02, F-05)
  async function recordWalkIn(req, res) {
    const centerId = centerOf(req);
    const donorId = Number(req.params.donorId);
    try {
      const { donor } = await donations.record({ donorId, centerId, correlationId: req.correlationId });
      await ctx.run(
        `UPDATE appointments SET statut = 'DONE' WHERE donor_id = ? AND center_id = ? AND statut = 'BOOKED'
           AND slot_date <= date('now', 'localtime', '+1 day')`,
        [donorId, centerId]
      );
      ctx.audit(req.user, 'DONATION_CONFIRMED', `Checked in and confirmed donation of ${donor.nom}`, req.correlationId);
      return res.json({ success: true, message: `Donation of ${donor.nom} confirmed. Stock and eligibility updated.` });
    } catch (err) {
      if (err instanceof donations.Refusal) return res.status(err.status).json({ success: false, message: err.message });
      throw err;
    }
  }

  // POST /center/appointments/:id/no-show
  async function markNoShow(req, res) {
    const appt = await ctx.get('SELECT * FROM appointments WHERE id = ?', [req.params.id]);
    if (!appt || (req.user.role !== 'ADMIN' && appt.center_id !== centerOf(req))) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }
    await ctx.run(`UPDATE appointments SET statut = 'NO_SHOW' WHERE id = ?`, [appt.id]);
    return res.json({ success: true, message: 'Marked as no-show.' });
  }

  return { lookupDonor, recordWalkIn, markNoShow };
};

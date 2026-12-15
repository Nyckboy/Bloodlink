const { evaluateEligibility, safeJson } = require('@bloodlink/shared');

/**
 * Domain logic of donor-service: eligibility uses the donor's OWN donation history
 * (interval + yearly cap, Moroccan rules), and every change is published as donor.updated
 * so that matching-service and reward-service keep their read models up to date.
 */
module.exports = function profiles(ctx) {
  async function countDonationsLast12Months(donorId) {
    const row = await ctx.get(
      `SELECT COUNT(*) AS c FROM donations
        WHERE donor_id = ? AND statut = 'CONFIRMED' AND date(date_don) >= date('now', '-365 days')`,
      [donorId]
    );
    return row.c;
  }

  async function eligibilityFor(donor) {
    return evaluateEligibility(donor, { donationsLast12Months: await countDonationsLast12Months(donor.user_id) });
  }

  async function getProfile(userId) {
    return ctx.get('SELECT * FROM donors WHERE user_id = ?', [userId]);
  }

  function present(donor) {
    return {
      ...donor,
      id: donor.user_id,
      disponible: Boolean(donor.disponible),
      share_prefs: safeJson(donor.share_prefs, {}),
      precheck_flags: safeJson(donor.precheck_flags, [])
    };
  }

  async function projection(userId) {
    const d = await getProfile(userId);
    if (!d) return null;
    const total = await ctx.get(`SELECT COUNT(*) AS n FROM donations WHERE donor_id = ? AND statut = 'CONFIRMED'`, [userId]);
    return {
      userId: d.user_id,
      nom: d.nom,
      groupe_sanguin: d.groupe_sanguin,
      sexe: d.sexe,
      date_naissance: d.date_naissance,
      poids: d.poids,
      dernier_don: d.dernier_don,
      ville: d.ville,
      latitude: d.latitude,
      longitude: d.longitude,
      rayon_alerte_km: d.rayon_alerte_km,
      disponible: Boolean(d.disponible),
      donationsLast12Months: await countDonationsLast12Months(userId),
      totalDonations: total.n
    };
  }

  async function publishProjection(userId, correlationId) {
    const p = await projection(userId);
    if (p) await ctx.publish('donor.updated', p, { correlationId });
  }

  return { countDonationsLast12Months, eligibilityFor, getProfile, present, projection, publishProjection };
};

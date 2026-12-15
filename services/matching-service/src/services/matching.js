const { CAN_RECEIVE_FROM, proximity, evaluateEligibility } = require('@bloodlink/shared');

/**
 * Matching algorithm (cahier §4.5):
 * compatible ABO/Rh + available + eligible (Moroccan rules) + within the donor's alert radius
 * (or same city when GPS is missing), sorted by distance. The donor's position is never returned.
 * exact = true -> only the same blood type (shortage invitations: O+ donors do not fix an O− shortage).
 */
module.exports = function matchingFactory(ctx) {
  async function findMatchingDonors({ groupe_sanguin, ville, latitude, longitude, excludeUserId = 0, exact = false, limit = 500 }) {
    const types = exact ? [groupe_sanguin] : CAN_RECEIVE_FROM[groupe_sanguin] || [groupe_sanguin];
    const rows = await ctx.all(
      `SELECT * FROM donor_projection WHERE disponible = 1 AND user_id != ? AND groupe_sanguin IN (${types.map(() => '?').join(',')})`,
      [Number(excludeUserId) || 0, ...types]
    );
    const target = { ville, latitude, longitude };
    const matched = [];
    for (const d of rows) {
      const { nearby, distance_km } = proximity(d, target);
      if (!nearby) continue;
      const elig = evaluateEligibility(d, { donationsLast12Months: d.donations_12m });
      if (!elig.eligible) continue;
      matched.push({ id: d.user_id, groupe_sanguin: d.groupe_sanguin, distance_km });
    }
    matched.sort((a, b) => (a.distance_km ?? 999) - (b.distance_km ?? 999));
    return matched.slice(0, limit);
  }

  async function stats() {
    const total = await ctx.get('SELECT COUNT(*) AS n FROM donor_projection');
    const rows = await ctx.all(
      `SELECT groupe_sanguin, COUNT(*) AS n FROM donor_projection WHERE disponible = 1 GROUP BY groupe_sanguin`
    );
    return { total: total.n, availableByType: Object.fromEntries(rows.map(r => [r.groupe_sanguin, r.n])) };
  }

  return { findMatchingDonors, stats };
};

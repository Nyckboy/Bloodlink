const { all } = require('../config/db');
const { CAN_RECEIVE_FROM } = require('../utils/eligibility');
const { proximity } = require('../utils/geo');
const { eligibilityFor } = require('./donorStats');

/**
 * Stand-in for matching-service (cahier §4.5):
 * compatible ABO/Rh + available + eligible (Moroccan rules) + within the donor's alert radius
 * (or same city when GPS is missing). Sorted by distance when known.
 * The donor's exact position is never returned, only the rounded distance.
 */
async function findMatchingDonors(target, { excludeUserId = 0 } = {}) {
  const compatible = CAN_RECEIVE_FROM[target.groupe_sanguin] || [target.groupe_sanguin];
  const placeholders = compatible.map(() => '?').join(',');
  const donors = await all(
    `SELECT id, nom, ville, latitude, longitude, rayon_alerte_km, date_naissance, poids, dernier_don, sexe, groupe_sanguin
       FROM users
      WHERE role = 'DONOR' AND disponible = 1 AND id != ? AND groupe_sanguin IN (${placeholders})`,
    [excludeUserId, ...compatible]
  );

  const matched = [];
  for (const d of donors) {
    const { nearby, distance_km } = proximity(d, target);
    if (!nearby) continue;
    const elig = await eligibilityFor(d);
    if (!elig.eligible) continue;
    matched.push({ id: d.id, groupe_sanguin: d.groupe_sanguin, distance_km });
  }
  matched.sort((a, b) => (a.distance_km ?? 999) - (b.distance_km ?? 999));
  return matched;
}

module.exports = { findMatchingDonors };

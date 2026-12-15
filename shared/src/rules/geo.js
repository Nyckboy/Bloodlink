/**
 * Great-circle distance between two GPS points (Haversine), in km.
 * Returns null when one of the points is missing.
 */
function haversineKm(lat1, lon1, lat2, lon2) {
  if ([lat1, lon1, lat2, lon2].some(v => v === null || v === undefined || Number.isNaN(Number(v)))) {
    return null;
  }
  const toRad = deg => (Number(deg) * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Number((2 * R * Math.asin(Math.sqrt(a))).toFixed(1));
}

function sameCity(a, b) {
  if (!a || !b) return false;
  const norm = s => s.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return norm(a) === norm(b);
}

/**
 * A donor is "nearby" a request when, with GPS on both sides, the distance is
 * within the donor's alert radius; otherwise when they live in the same city.
 * The exact donor location is never returned, only the rounded distance.
 */
function proximity(donor, request) {
  const distance = haversineKm(donor.latitude, donor.longitude, request.latitude, request.longitude);
  if (distance !== null) {
    return { nearby: distance <= Number(donor.rayon_alerte_km || 10), distance_km: distance };
  }
  return { nearby: sameCity(donor.ville, request.ville), distance_km: null };
}

module.exports = { haversineKm, sameCity, proximity };

const { clients } = require('@bloodlink/shared');

/**
 * Reads owned by other services, through their APIs (never their databases):
 *  - donor profile + eligibility -> donor-service
 *  - center details               -> inventory-service
 *  - compatible eligible donors   -> matching-service
 */
module.exports = function directory() {
  async function donor(userId, correlationId) {
    try {
      return await clients.donor.get(`/internal/profiles/${Number(userId)}`, { correlationId }); // { profile, eligibility }
    } catch (err) {
      if (err.status === 404) return null; // agents / admins have no donor profile
      throw err;
    }
  }

  async function center(centerId, correlationId) {
    if (!centerId) return null;
    try {
      const { center: c } = await clients.inventory.get(`/internal/centers/${Number(centerId)}`, { correlationId });
      return c;
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
  }

  async function match(target, correlationId) {
    const { donors } = await clients.matching.post('/internal/match', target, { correlationId, retry: 1 });
    return donors;
  }

  return { donor, center, match };
};

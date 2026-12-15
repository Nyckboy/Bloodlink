const express = require('express');
const { requireInternal, handler, BLOOD_TYPES } = require('@bloodlink/shared');

module.exports = function internalRoutes(matching) {
  const router = express.Router();
  router.use(requireInternal);

  // POST /internal/match { groupe_sanguin, ville, latitude, longitude, excludeUserId, exact }
  router.post('/match', handler(async (req, res) => {
    const b = req.body || {};
    const groupe = String(b.groupe_sanguin || '').toUpperCase();
    if (!BLOOD_TYPES.includes(groupe)) return res.status(400).json({ success: false, message: 'Valid blood type is required.' });
    const donors = await matching.findMatchingDonors({ ...b, groupe_sanguin: groupe });
    res.json({ success: true, count: donors.length, donors });
  }, 'match'));

  router.get('/stats', handler(async (req, res) => res.json({ success: true, ...(await matching.stats()) }), 'stats'));
  return router;
};

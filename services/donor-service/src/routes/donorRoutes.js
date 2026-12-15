const express = require('express');
const { requireRole, handler } = require('@bloodlink/shared');

module.exports = function donorRoutes({ donor, center, internal }) {
  const router = express.Router();
  const DONOR = requireRole('DONOR');
  const CENTER = requireRole('CENTER_AGENT', 'ADMIN');

  // public
  router.get('/api/platform/public/config', donor.getPublicConfig);

  // donor space
  router.get('/api/platform/donor/overview', DONOR, handler(donor.getOverview, 'donor overview'));
  router.post('/api/platform/donor/precheck', DONOR, handler(donor.submitPrecheck, 'precheck'));
  router.put('/api/platform/donor/share-prefs', DONOR, handler(donor.updateSharePrefs, 'share prefs'));
  router.get('/api/platform/donor/centers/:centerId/slots', DONOR, handler(donor.getCenterSlots, 'slots'));
  router.post('/api/platform/donor/appointments', DONOR, handler(donor.bookAppointment, 'book appointment'));
  router.post('/api/platform/donor/appointments/:id/cancel', DONOR, handler(donor.cancelAppointment, 'cancel appointment'));

  // center agent actions on donors
  router.get('/api/platform/center/donors/lookup', CENTER, handler(center.lookupDonor, 'lookup'));
  router.post('/api/platform/center/donors/:donorId/donate', CENTER, handler(center.recordWalkIn, 'walk-in'));
  router.post('/api/platform/center/appointments/:id/no-show', CENTER, handler(center.markNoShow, 'no-show'));

  return router;
};

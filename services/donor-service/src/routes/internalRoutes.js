const express = require('express');
const { requireInternal, handler } = require('@bloodlink/shared');

module.exports = function internalRoutes(internal) {
  const router = express.Router();
  router.use(requireInternal);
  router.post('/profiles', handler(internal.createProfile, 'create profile'));
  router.get('/profiles/:id', handler(internal.getProfile, 'get profile'));
  router.put('/profiles/:id', handler(internal.updateProfile, 'update profile'));
  router.get('/donors/snapshot', handler(internal.snapshot, 'snapshot'));
  router.post('/donations', handler(internal.recordDonation, 'record donation'));
  router.post('/donations/dispatch', handler(internal.dispatch, 'dispatch'));
  router.get('/centers/:id/workspace', handler(internal.centerWorkspace, 'center workspace'));
  router.get('/stats', handler(internal.stats, 'stats'));
  return router;
};

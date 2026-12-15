const express = require('express');
const { requireInternal, handler } = require('@bloodlink/shared');

module.exports = function internalRoutes(c) {
  const router = express.Router();
  router.use(requireInternal);
  router.post('/alerts', handler(c.alerts, 'alerts'));
  router.get('/centers/:id/workspace', handler(c.centerWorkspace, 'center workspace'));
  router.get('/centers/:id/open-urgent', handler(c.openUrgent, 'open urgent'));
  router.get('/stats', handler(c.stats, 'stats'));
  router.get('/responders', handler(c.responders, 'responders'));
  return router;
};

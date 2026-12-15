const express = require('express');
const { requireAuth, requireRole, handler } = require('@bloodlink/shared');

module.exports = function inventoryRoutes(c) {
  const router = express.Router();
  const CENTER = requireRole('CENTER_AGENT', 'ADMIN');
  const ADMIN = requireRole('ADMIN');
  router.get('/api/platform/public/overview', handler(c.getPublicOverview, 'public overview'));
  router.get('/api/community/centers', requireAuth, handler(c.listCenters, 'list centers'));
  router.get('/api/platform/center/overview', CENTER, handler(c.getCenterOverview, 'center overview'));
  router.post('/api/platform/center/stock/adjust', CENTER, handler(c.adjustStock, 'adjust stock'));
  router.post('/api/platform/admin/centers/:centerId/approve', ADMIN, handler(c.approveCenter, 'approve center'));
  router.post('/api/platform/admin/centers/:centerId/reject', ADMIN, handler(c.rejectCenter, 'reject center'));
  return router;
};

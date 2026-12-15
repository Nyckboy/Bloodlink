const express = require('express');
const { requireRole, handler } = require('@bloodlink/shared');

module.exports = function adminRoutes(c) {
  const router = express.Router();
  const ADMIN = requireRole('ADMIN');
  router.get('/api/platform/admin/overview', ADMIN, handler(c.getOverview, 'admin overview'));
  router.get('/api/platform/admin/audit.csv', ADMIN, handler(c.exportCsv, 'audit csv'));
  return router;
};

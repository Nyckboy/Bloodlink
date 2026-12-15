const express = require('express');
const { requireInternal, handler } = require('@bloodlink/shared');

/** Service-to-service API (never exposed by the gateway). */
module.exports = function internalRoutes(ctx) {
  const router = express.Router();
  router.use(requireInternal);

  // Used by notification-service to reach admins / the agents of a center.
  router.get('/users', handler(async (req, res) => {
    const where = [];
    const params = [];
    if (req.query.role) { where.push('role = ?'); params.push(String(req.query.role)); }
    if (req.query.center_id) { where.push('center_id = ?'); params.push(Number(req.query.center_id)); }
    const users = await ctx.all(
      `SELECT id, nom, role, center_id FROM users ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id`,
      params
    );
    res.json({ success: true, users });
  }, 'internal users'));

  router.get('/users/:id', handler(async (req, res) => {
    const user = await ctx.get(
      `SELECT id, nom, email, telephone, role, ville, center_id, center_name, center_verified, referral_code, referred_by
         FROM users WHERE id = ?`,
      [req.params.id]
    );
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
    res.json({ success: true, user });
  }, 'internal user'));

  return router;
};

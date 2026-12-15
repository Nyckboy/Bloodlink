const express = require('express');
const { requireAuth, handler } = require('@bloodlink/shared');
const authController = require('../controllers/authController');

/** Public paths are the same as in the monolith: the web app did not change. */
module.exports = function authRoutes(ctx) {
  const c = authController(ctx);
  const router = express.Router();
  router.post('/register', handler(c.register, 'register'));
  router.post('/login', handler(c.login, 'login'));
  router.post('/logout', c.logout);
  router.post('/forgot-password', handler(c.forgotPassword, 'forgotPassword'));
  router.post('/reset-password', handler(c.resetPassword, 'resetPassword'));
  router.get('/me', requireAuth, handler(c.getMe, 'getMe'));
  router.put('/profile', requireAuth, handler(c.updateProfile, 'updateProfile'));
  router.put('/change-password', requireAuth, handler(c.changePassword, 'changePassword'));
  return router;
};

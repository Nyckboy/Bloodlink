const express = require('express');
const { requireAuth, handler } = require('@bloodlink/shared');

module.exports = function notificationRoutes(c) {
  const router = express.Router();
  router.get('/api/platform/notifications', requireAuth, handler(c.list, 'notifications'));
  router.post('/api/platform/notifications/read', requireAuth, handler(c.markRead, 'mark read'));
  router.get('/api/platform/push/key', handler(c.pushKey, 'push key'));
  router.post('/api/platform/push/subscribe', requireAuth, handler(c.subscribe, 'push subscribe'));
  router.post('/api/platform/push/unsubscribe', requireAuth, handler(c.unsubscribe, 'push unsubscribe'));
  return router;
};

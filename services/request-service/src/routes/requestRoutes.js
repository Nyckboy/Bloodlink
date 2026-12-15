const express = require('express');
const { requireAuth, requireRole, handler } = require('@bloodlink/shared');

module.exports = function requestRoutes({ community: cm, center: ce }) {
  const router = express.Router();
  const CENTER = requireRole('CENTER_AGENT', 'ADMIN');
  const DONOR = requireRole('DONOR');
  const ADMIN = requireRole('ADMIN');

  // community (same level for every authenticated user)
  router.get('/api/community/public', handler(cm.getPublic, 'community public'));
  router.get('/api/community/feed', requireAuth, handler(cm.getFeed, 'community feed'));
  router.get('/api/community/mine', requireAuth, handler(cm.getMine, 'community mine'));
  router.post('/api/community', requireAuth, handler(cm.createRequest, 'community create'));
  router.post('/api/community/:id/respond', requireAuth, handler(cm.respond, 'community respond'));
  router.post('/api/community/:id/responses/:responseId/arrived', requireAuth, handler(cm.markArrived, 'community arrived'));
  router.post('/api/community/:id/close', requireAuth, handler(cm.close, 'community close'));
  router.post('/api/community/:id/report', requireAuth, handler(cm.report, 'community report'));

  // donor answers to center alerts
  router.post('/api/platform/donor/alerts/:requestId/respond', DONOR, handler(ce.respondToAlert, 'respond alert'));

  // center workspace
  router.post('/api/platform/center/requests', CENTER, handler(ce.createUrgentRequest, 'urgent request'));
  router.post('/api/platform/center/responses/:responseId/confirm', CENTER, handler(ce.confirmResponse, 'confirm response'));
  router.post('/api/platform/center/responses/:responseId/ineligible', CENTER, handler(ce.markIneligible, 'ineligible'));
  router.post('/api/platform/center/community-responses/:responseId/confirm', CENTER, handler(ce.confirmCommunity, 'confirm community'));
  router.post('/api/platform/center/community-responses/:responseId/ineligible', CENTER, handler(ce.communityIneligible, 'community ineligible'));
  router.post('/api/platform/center/community/:id/verify', CENTER, handler(ce.verifyCommunity, 'verify community'));

  // national moderation
  router.get('/api/platform/admin/moderation', ADMIN, handler(ce.moderationQueue, 'moderation queue'));
  router.post('/api/platform/admin/moderation/:id', ADMIN, handler(ce.moderate, 'moderate'));
  return router;
};

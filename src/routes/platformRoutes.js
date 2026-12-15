const express = require('express');
const router = express.Router();
const platformController = require('../controllers/platformController');
const { authenticateToken, requireRole } = require('../middleware/auth');

const CENTER = [authenticateToken, requireRole('CENTER_AGENT', 'ADMIN')];
const DONOR = [authenticateToken, requireRole('DONOR')];
const ADMIN = [authenticateToken, requireRole('ADMIN')];

// Public live overview for landing page + medical rules / legal notices (M-04)
router.get('/public/overview', platformController.getPublicOverview);
router.get('/public/config', platformController.getPublicConfig);

// Notifications (every role)
router.get('/notifications', authenticateToken, platformController.getNotifications);
router.post('/notifications/read', authenticateToken, platformController.markNotificationsRead);
router.get('/push/key', platformController.getPushKey);
router.post('/push/subscribe', authenticateToken, platformController.subscribePush);
router.post('/push/unsubscribe', authenticateToken, platformController.unsubscribePush);

// Center Agent routes
router.get('/center/overview', ...CENTER, platformController.getCenterOverview);
router.post('/center/stock/adjust', ...CENTER, platformController.adjustCenterStock);
router.post('/center/requests', ...CENTER, platformController.createUrgentRequest);
router.post('/center/responses/:responseId/confirm', ...CENTER, platformController.confirmDonorResponse);
router.post('/center/responses/:responseId/ineligible', ...CENTER, platformController.markIneligibleOnSite);
router.post('/center/community-responses/:responseId/confirm', ...CENTER, platformController.confirmCommunityResponse);
router.post('/center/community-responses/:responseId/ineligible', ...CENTER, platformController.markCommunityIneligible);
router.post('/center/community/:id/verify', ...CENTER, platformController.verifyCommunityRequest);
router.get('/center/donors/lookup', ...CENTER, platformController.lookupDonor);
router.post('/center/donors/:donorId/donate', ...CENTER, platformController.recordWalkInDonation);
router.post('/center/appointments/:id/no-show', ...CENTER, platformController.markNoShow);

// Donor routes
router.get('/donor/overview', ...DONOR, platformController.getDonorOverview);
router.post('/donor/alerts/:requestId/respond', ...DONOR, platformController.respondToAlert);
router.post('/donor/precheck', ...DONOR, platformController.submitPrecheck);
router.put('/donor/share-prefs', ...DONOR, platformController.updateSharePrefs);
router.get('/donor/centers/:centerId/slots', ...DONOR, platformController.getCenterSlots);
router.post('/donor/appointments', ...DONOR, platformController.bookAppointment);
router.post('/donor/appointments/:id/cancel', ...DONOR, platformController.cancelAppointment);

// Admin routes
router.get('/admin/overview', ...ADMIN, platformController.getAdminOverview);
router.post('/admin/centers/:centerId/approve', ...ADMIN, platformController.approveCenter);
router.post('/admin/centers/:centerId/reject', ...ADMIN, platformController.rejectCenter);
router.get('/admin/moderation', ...ADMIN, platformController.getModerationQueue);
router.post('/admin/moderation/:id', ...ADMIN, platformController.moderateCommunityRequest);
router.get('/admin/audit.csv', ...ADMIN, platformController.exportAuditCsv);

module.exports = router;

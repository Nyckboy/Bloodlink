const express = require('express');
const router = express.Router();
const platformController = require('../controllers/platformController');
const { authenticateToken, requireRole } = require('../middleware/auth');

// Public live overview for landing page
router.get('/public/overview', platformController.getPublicOverview);

// Center Agent routes
router.get('/center/overview', authenticateToken, requireRole('CENTER_AGENT', 'ADMIN'), platformController.getCenterOverview);
router.post('/center/stock/adjust', authenticateToken, requireRole('CENTER_AGENT', 'ADMIN'), platformController.adjustCenterStock);
router.post('/center/requests', authenticateToken, requireRole('CENTER_AGENT', 'ADMIN'), platformController.createUrgentRequest);
router.post('/center/responses/:responseId/confirm', authenticateToken, requireRole('CENTER_AGENT', 'ADMIN'), platformController.confirmDonorResponse);
router.post('/center/responses/:responseId/ineligible', authenticateToken, requireRole('CENTER_AGENT', 'ADMIN'), platformController.markIneligibleOnSite);

// Donor routes
router.get('/donor/overview', authenticateToken, requireRole('DONOR'), platformController.getDonorOverview);
router.post('/donor/alerts/:requestId/respond', authenticateToken, requireRole('DONOR'), platformController.respondToAlert);

// Admin routes
router.get('/admin/overview', authenticateToken, requireRole('ADMIN'), platformController.getAdminOverview);
router.post('/admin/centers/:centerId/approve', authenticateToken, requireRole('ADMIN'), platformController.approveCenter);
router.post('/admin/centers/:centerId/reject', authenticateToken, requireRole('ADMIN'), platformController.rejectCenter);

module.exports = router;

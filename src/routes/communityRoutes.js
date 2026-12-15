const express = require('express');
const router = express.Router();
const communityController = require('../controllers/communityController');
const { authenticateToken } = require('../middleware/auth');
const { postLimiter } = require('../middleware/security');

// Public, anonymised list of open community requests (shareable link, R-04)
router.get('/public', communityController.getPublicRequests);

// Every authenticated user (DONOR, CENTER_AGENT, ADMIN) has the same rights here:
// no requireRole() on purpose — anyone who needs blood can ask, anyone compatible can answer.
router.get('/centers', authenticateToken, communityController.listCenters);
router.get('/feed', authenticateToken, communityController.getFeed);
router.get('/mine', authenticateToken, communityController.getMyRequests);
router.post('/', authenticateToken, postLimiter, communityController.createRequest);
router.post('/:id/respond', authenticateToken, communityController.respondToRequest);
router.post('/:id/responses/:responseId/arrived', authenticateToken, communityController.markArrived);
router.post('/:id/close', authenticateToken, communityController.closeRequest);
router.post('/:id/report', authenticateToken, postLimiter, communityController.reportRequest);

module.exports = router;

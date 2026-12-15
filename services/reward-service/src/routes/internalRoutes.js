const express = require('express');
const { requireInternal, handler } = require('@bloodlink/shared');

module.exports = function internalRoutes(rewards) {
  const router = express.Router();
  router.use(requireInternal);
  router.get('/rewards/:userId', handler(async (req, res) => {
    res.json({ success: true, ...(await rewards.rewardsFor(Number(req.params.userId))) });
  }, 'rewards'));
  return router;
};

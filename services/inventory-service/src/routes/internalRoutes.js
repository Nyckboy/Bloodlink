const express = require('express');
const { requireInternal, handler } = require('@bloodlink/shared');

module.exports = function internalRoutes(c) {
  const router = express.Router();
  router.use(requireInternal);
  router.post('/centers', handler(c.createCenter, 'create center'));
  router.get('/centers', handler(c.listCenters, 'list centers'));
  router.get('/centers/:id', handler(c.getCenter, 'get center'));
  router.delete('/centers/:id', handler(c.deleteCenter, 'delete center'));
  router.get('/centers/:id/stocks', handler(c.centerStocks, 'center stocks'));
  router.get('/centers/:id/forecast', handler(c.centerForecast, 'center forecast'));
  router.get('/national', handler(c.national, 'national'));
  return router;
};

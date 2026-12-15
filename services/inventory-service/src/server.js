const { createService, runIfMain } = require('@bloodlink/shared');
const { schema, seed } = require('./config/db');
const forecastFactory = require('./services/forecast');
const { registerHandlers } = require('./services/eventHandlers');
const inventoryControllerFactory = require('./controllers/inventoryController');
const internalControllerFactory = require('./controllers/internalController');
const inventoryRoutes = require('./routes/inventoryRoutes');
const internalRoutes = require('./routes/internalRoutes');

/**
 * inventory-service — port 3003
 * Owns: transfusion centers (+ national approval, UC6), blood stocks (UC2), stock movements, shortage forecast.
 * Publishes: center.registered, center.approved, center.rejected, stock.updated, stock.low, audit.logged
 * Consumes: donation.confirmed (+1 bag)
 * Calls (REST): request-service & donor-service (center workspace), matching-service (landing page counts)
 */
let forecast;
const service = createService({
  name: 'inventory-service',
  dir: __dirname + '/..',
  defaultPort: 3003,
  schema,
  seed: ctx => seed(ctx, forecast),
  subscribe: (bus, ctx) => registerHandlers(bus, ctx, forecast),
  routes(app, ctx) {
    forecast = forecastFactory(ctx);
    const controller = inventoryControllerFactory(ctx, forecast);
    app.use(inventoryRoutes(controller));
    app.use('/internal', internalRoutes(internalControllerFactory(ctx, forecast, controller.computeStockStatus)));
  },
  jobs: () => [{ every: 6 * 3600 * 1000, run: () => forecast.runShortageForecast() }]
});

service.runShortageForecast = () => forecast.runShortageForecast();
runIfMain(module, service);
module.exports = service;

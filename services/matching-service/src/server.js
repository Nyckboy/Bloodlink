const { createService, runIfMain } = require('@bloodlink/shared');
const { schema } = require('./config/db');
const projectionFactory = require('./services/projection');
const matchingFactory = require('./services/matching');
const internalRoutes = require('./routes/internalRoutes');

/**
 * matching-service — port 3005
 * Owns: the donor read model used to find compatible, eligible, nearby donors.
 * Consumes: donor.updated
 * Exposes (internal): POST /internal/match, GET /internal/stats
 */
let projection;
const service = createService({
  name: 'matching-service',
  dir: __dirname + '/..',
  defaultPort: 3005,
  schema,
  subscribe(bus) {
    bus.subscribe('donor.updated', p => projection.upsert(p));
  },
  // Rebuild the read model in the background if it is empty (does not block start-up).
  seed: async () => {
    service.bootstrapping = projection.bootstrap().catch(() => 0);
  },
  routes(app, ctx) {
    projection = projectionFactory(ctx);
    app.use('/internal', internalRoutes(matchingFactory(ctx)));
  }
});

runIfMain(module, service);
module.exports = service;

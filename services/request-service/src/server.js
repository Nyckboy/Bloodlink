const { createService, runIfMain } = require('@bloodlink/shared');
const { schema, seed } = require('./config/db');
const directoryFactory = require('./services/directory');
const requestsFactory = require('./services/requests');
const communityControllerFactory = require('./controllers/communityController');
const centerControllerFactory = require('./controllers/centerController');
const internalControllerFactory = require('./controllers/internalController');
const requestRoutes = require('./routes/requestRoutes');
const internalRoutes = require('./routes/internalRoutes');

/**
 * request-service — port 3004
 * Owns: urgent requests (centers), community requests (peer-to-peer, same level for everyone),
 *       donor answers, reports & moderation, "Verified by the center" badge.
 * Publishes: donors.matched, request.response, request.closed, request.verified, request.suspended,
 *            request.removed, community.donated, audit.logged
 * Calls (REST): matching-service (/match), donor-service (profile, eligibility, record donation), inventory-service (center)
 */
const service = createService({
  name: 'request-service',
  dir: __dirname + '/..',
  defaultPort: 3004,
  schema,
  seed,
  routes(app, ctx) {
    const dir = directoryFactory();
    const helpers = requestsFactory(ctx);
    app.use(requestRoutes({
      community: communityControllerFactory(ctx, dir, helpers),
      center: centerControllerFactory(ctx, dir, helpers)
    }));
    app.use('/internal', internalRoutes(internalControllerFactory(ctx, helpers)));
  }
});

runIfMain(module, service);
module.exports = service;

const { createService, runIfMain } = require('@bloodlink/shared');
const { schema } = require('./config/db');
const rewardsFactory = require('./services/rewards');
const internalRoutes = require('./routes/internalRoutes');

/**
 * reward-service — port 3007
 * Owns: badges (First Drop, Rapid Responder, Rare Type Hero, 5x Lifesaver, Ambassador) and referral counters.
 * Consumes: donor.updated, user.registered, request.response
 * Exposes (internal): GET /internal/rewards/:userId (used by the donor dashboard)
 */
let rewards;
const service = createService({
  name: 'reward-service',
  dir: __dirname + '/..',
  defaultPort: 3007,
  schema,
  subscribe(bus) {
    bus.subscribe('donor.updated', p => rewards.onDonorUpdated(p));
    bus.subscribe('user.registered', p => rewards.onUserRegistered(p));
    bus.subscribe('request.response', p => rewards.onResponse(p));
  },
  seed: async () => {
    service.bootstrapping = rewards.bootstrap().catch(() => {});
  },
  routes(app, ctx) {
    rewards = rewardsFactory(ctx);
    app.use('/internal', internalRoutes(rewards));
  }
});

runIfMain(module, service);
module.exports = service;

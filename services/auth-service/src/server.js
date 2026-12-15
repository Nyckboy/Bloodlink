const { createService, runIfMain } = require('@bloodlink/shared');
const { schema, seed } = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const internalRoutes = require('./routes/internalRoutes');
const { registerHandlers } = require('./services/eventHandlers');

/**
 * auth-service — port 3001
 * Owns: user accounts, password hashes, JWT, reset codes, referral codes.
 * Publishes: user.registered, audit.logged
 * Consumes: center.approved, center.rejected (keeps the agent's "verified" flag in sync)
 */
const service = createService({
  name: 'auth-service',
  dir: __dirname + '/..',
  defaultPort: 3001,
  schema,
  seed,
  subscribe: registerHandlers,
  routes(app, ctx) {
    app.use('/api/auth', authRoutes(ctx));
    app.use('/internal', internalRoutes(ctx));
  }
});

runIfMain(module, service);
module.exports = service;

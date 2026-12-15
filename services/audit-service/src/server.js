const { createService, runIfMain } = require('@bloodlink/shared');
const { schema, seed } = require('./config/db');
const adminControllerFactory = require('./controllers/adminController');
const adminRoutes = require('./routes/adminRoutes');

/**
 * audit-service — port 3008
 * Owns: the national audit trail (who did what, from which service) and the national admin dashboard.
 * Consumes: audit.logged (published by every service)
 * Calls (REST): inventory, donor and request services (national KPIs)
 */
const service = createService({
  name: 'audit-service',
  dir: __dirname + '/..',
  defaultPort: 3008,
  schema,
  seed,
  subscribe(bus, ctx) {
    bus.subscribe('audit.logged', async (p, envelope) => {
      await ctx.run(
        `INSERT OR IGNORE INTO audit_logs (actor_name, actor_role, action, details, service, event_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [String(p.actor_name || 'system').slice(0, 120), String(p.actor_role || 'SYSTEM').slice(0, 30), String(p.action).slice(0, 60),
          String(p.details || '').slice(0, 500), p.service || envelope.source, envelope.eventId,
          envelope.occurredAt.replace('T', ' ').slice(0, 19)]
      );
    });
  },
  routes(app, ctx) {
    app.use(adminRoutes(adminControllerFactory(ctx)));
  }
});

runIfMain(module, service);
module.exports = service;

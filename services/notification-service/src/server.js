const { createService, runIfMain } = require('@bloodlink/shared');
const { schema } = require('./config/db');
const pushFactory = require('./services/push');
const notifyFactory = require('./services/notify');
const { registerHandlers } = require('./services/eventHandlers');
const notificationControllerFactory = require('./controllers/notificationController');
const notificationRoutes = require('./routes/notificationRoutes');

/**
 * notification-service — port 3006
 * Owns: in-app notifications, browser push subscriptions, VAPID keys (free web push, no Firebase).
 * Consumes: user.registered, donors.matched, request.response, request.closed, request.verified,
 *           request.suspended, request.removed, community.donated, donation.confirmed, donation.dispatched,
 *           appointment.booked, appointment.reminder, donor.eligible.again, stock.low
 * Calls (REST): auth-service (admins / agents of a center), matching-service (shortage invitations)
 */
let n;
const service = createService({
  name: 'notification-service',
  dir: __dirname + '/..',
  defaultPort: 3006,
  schema,
  subscribe: (bus, ctx) => registerHandlers(bus, ctx, n),
  routes(app, ctx) {
    const push = pushFactory(ctx);
    n = notifyFactory(ctx, push);
    app.use(notificationRoutes(notificationControllerFactory(ctx, n, push)));
  }
});

runIfMain(module, service);
module.exports = service;

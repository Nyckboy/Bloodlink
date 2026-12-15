const { createService, runIfMain } = require('@bloodlink/shared');
const { schema, seed } = require('./config/db');
const profilesFactory = require('./services/profiles');
const donationsFactory = require('./services/donations');
const jobsFactory = require('./services/jobs');
const donorControllerFactory = require('./controllers/donorController');
const centerControllerFactory = require('./controllers/centerController');
const internalControllerFactory = require('./controllers/internalController');
const donorRoutes = require('./routes/donorRoutes');
const internalRoutes = require('./routes/internalRoutes');

/**
 * donor-service — port 3002
 * Owns: donor medical profile, eligibility (Moroccan rules), donation history, appointments,
 *       pre-donation questionnaire, share-card preferences, donor card lookup.
 * Publishes: donor.updated, donation.confirmed, donation.dispatched, appointment.booked,
 *            appointment.reminder, donor.eligible.again, audit.logged
 * Calls (REST): inventory-service (center info), request-service (alerts), reward-service (badges)
 */
let profiles;
let jobsApi;
const service = createService({
  name: 'donor-service',
  dir: __dirname + '/..',
  defaultPort: 3002,
  schema,
  seed: ctx => seed(ctx, profiles),
  routes(app, ctx) {
    profiles = profilesFactory(ctx);
    const donations = donationsFactory(ctx, profiles);
    const controllers = {
      donor: donorControllerFactory(ctx, profiles),
      center: centerControllerFactory(ctx, profiles, donations),
      internal: internalControllerFactory(ctx, profiles, donations)
    };
    app.use(donorRoutes(controllers));
    app.use('/internal', internalRoutes(controllers.internal));
    jobsApi = jobsFactory(ctx, profiles);
  },
  jobs: () => [{ every: 6 * 3600 * 1000, run: () => jobsApi.runDailyJobs() }]
});

service.runDailyJobs = () => jobsApi.runDailyJobs();
runIfMain(module, service);
module.exports = service;

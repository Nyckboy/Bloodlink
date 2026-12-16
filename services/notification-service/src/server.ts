import http from 'http';
import { MongoClient } from 'mongodb';
import webpush from 'web-push';
import {
  createLogger,
  createServiceApp,
  createVerifier,
  intEnv,
  requireEnv,
  ResilientClient
} from '@bloodlink/common';
import { EventBus } from '@bloodlink/events';
import { MongoIdempotencyStore, MongoNotificationStore, MongoPushStore, loadVapidKeys } from './mongoStore';
import { createMailer, createPushSender, createRealtime, HttpDirectory } from './channels';
import { NotificationService, SERVICE_NAME } from './service';
import { notificationRoutes } from './routes';
import { registerConsumers } from './consumers';

async function main() {
  const logger = createLogger(SERVICE_NAME);
  const mongo = new MongoClient(requireEnv('MONGO_URL'));
  await mongo.connect();
  const db = mongo.db(process.env.MONGO_DB ?? 'notification_db');

  const store = new MongoNotificationStore(db);
  const pushStore = new MongoPushStore(db);
  const idempotency = new MongoIdempotencyStore(db);
  await Promise.all([store.init(), pushStore.init(), idempotency.init()]);

  // Free web push: VAPID keys from the environment, or generated once and kept in Mongo.
  const vapid =
    process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
      ? { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY }
      : await loadVapidKeys(db, () => webpush.generateVAPIDKeys());
  const push = createPushSender(vapid, process.env.VAPID_SUBJECT ?? 'mailto:contact@bloodlink.ma');

  const smtpUrl = process.env.SMTP_URL;
  const mailer = smtpUrl
    ? createMailer(smtpUrl, process.env.MAIL_FROM ?? 'BloodLink <alertes@bloodlink.ma>')
    : null;
  if (!mailer) logger.warn('SMTP_URL not set: no emails are sent');

  const directory = new HttpDirectory(
    new ResilientClient('donor-service', { baseURL: requireEnv('DONOR_SERVICE_URL') }),
    new ResilientClient('inventory-service', { baseURL: requireEnv('INVENTORY_SERVICE_URL') }),
    new ResilientClient('matching-service', { baseURL: requireEnv('MATCHING_SERVICE_URL'), timeoutMs: 5000 })
  );

  const verify = createVerifier({
    issuer: requireEnv('KEYCLOAK_ISSUER', 'http://localhost:8080/realms/bloodlink'),
    allowedClients: (process.env.KEYCLOAK_ALLOWED_CLIENTS ?? 'bloodlink-web').split(',').map((s) => s.trim()),
    jwksUrl: requireEnv(
      'KEYCLOAK_JWKS_URL',
      'http://localhost:8080/realms/bloodlink/protocol/openid-connect/certs'
    )
  });

  const bus = new EventBus(requireEnv('RABBITMQ_URL'), SERVICE_NAME, logger);

  // Socket.IO needs the HTTP server before the app exists. The request handler must be on the
  // server BEFORE Socket.IO attaches: Socket.IO then answers /socket.io and passes the rest on.
  // (Added after, Express would also see /socket.io and answer 404.)
  let app: http.RequestListener | null = null;
  const server = http.createServer((req, res) => app?.(req, res));
  const corsOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173').split(',').map((s) => s.trim());
  const { io, realtime } = createRealtime(server, verify, corsOrigins, logger);

  const service = new NotificationService({
    store,
    pushStore,
    realtime,
    push,
    mailer,
    directory,
    logger,
    appUrl: process.env.APP_URL ?? 'http://localhost:5173'
  });

  app = createServiceApp({
    service: SERVICE_NAME,
    logger,
    routes: notificationRoutes(service, vapid.publicKey),
    readiness: {
      mongodb: async () => (await db.command({ ping: 1 })).ok === 1,
      rabbitmq: () => bus.isConnected
    }
  });

  await bus.connect();
  await registerConsumers(bus, service, idempotency);

  const port = intEnv('PORT', 3005);
  server.listen(port, () => logger.info({ port }, `${SERVICE_NAME} listening`));

  const shutdown = async () => {
    logger.info('Shutting down');
    io.close();
    server.close();
    await bus.close();
    await mongo.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

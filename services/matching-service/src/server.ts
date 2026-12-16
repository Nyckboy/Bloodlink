import { PrismaClient } from '../generated/prisma';
import { createLogger, createServiceApp, intEnv, requireEnv, ResilientClient } from '@bloodlink/common';
import { EventBus } from '@bloodlink/events';
import { PrismaIdempotencyStore, PrismaProjectionRepository } from './prismaRepository';
import { MatchingService, SERVICE_NAME } from './service';
import { matchingRoutes } from './routes';
import { registerConsumers } from './consumers';
import { resyncFromDonorService } from './resync';

async function main() {
  const logger = createLogger(SERVICE_NAME);
  const prisma = new PrismaClient();
  const bus = new EventBus(requireEnv('RABBITMQ_URL'), SERVICE_NAME, logger);

  const repo = new PrismaProjectionRepository(prisma);
  const service = new MatchingService(repo);

  const app = createServiceApp({
    service: SERVICE_NAME,
    logger,
    routes: matchingRoutes(service),
    readiness: { database: () => repo.ping(), rabbitmq: () => bus.isConnected }
  });

  await prisma.$connect();
  await bus.connect();
  await registerConsumers(bus, service, new PrismaIdempotencyStore(prisma));

  // Empty read model (first start): copy the donors once. Events keep it up to date afterwards.
  const donorUrl = process.env.DONOR_SERVICE_URL;
  if (donorUrl && (await repo.count()) === 0) {
    const donors = new ResilientClient('donor-service', { baseURL: donorUrl });
    resyncFromDonorService(service, donors)
      .then((n) => logger.info({ donors: n }, 'Read model filled from donor-service'))
      .catch((err) => logger.warn({ err }, 'Could not fill the read model from donor-service; events will'));
  }

  const port = intEnv('PORT', 3004);
  const server = app.listen(port, () => logger.info({ port }, `${SERVICE_NAME} listening`));

  const shutdown = async () => {
    logger.info('Shutting down');
    server.close();
    await bus.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

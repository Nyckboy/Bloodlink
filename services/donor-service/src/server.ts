import { PrismaClient } from '../generated/prisma';
import { createLogger, createServiceApp, intEnv, requireEnv } from '@bloodlink/common';
import { EventBus } from '@bloodlink/events';
import { PrismaDonorRepository, PrismaIdempotencyStore } from './prismaRepository';
import { DonorService, SERVICE_NAME } from './service';
import { donorRoutes } from './routes';
import { registerConsumers } from './consumers';

async function main() {
  const logger = createLogger(SERVICE_NAME);
  const prisma = new PrismaClient();
  const bus = new EventBus(requireEnv('RABBITMQ_URL'), SERVICE_NAME, logger);

  const repo = new PrismaDonorRepository(prisma);
  const service = new DonorService(repo, bus, logger);

  const app = createServiceApp({
    service: SERVICE_NAME,
    logger,
    routes: donorRoutes(service),
    readiness: { database: () => repo.ping(), rabbitmq: () => bus.isConnected }
  });

  await prisma.$connect();
  await bus.connect();
  await registerConsumers(bus, service, new PrismaIdempotencyStore(prisma));

  const port = intEnv('PORT', 3001);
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

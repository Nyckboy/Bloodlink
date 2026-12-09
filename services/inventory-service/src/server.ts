import { PrismaClient } from '../generated/prisma';
import { createLogger, createServiceApp, intEnv, requireEnv } from '@bloodlink/common';
import { EventBus } from '@bloodlink/events';
import { PrismaInventoryRepository, PrismaIdempotencyStore } from './prismaRepository';
import { InventoryService, SERVICE_NAME } from './service';
import { inventoryRoutes } from './routes';
import { registerConsumers } from './consumers';

async function main() {
  const logger = createLogger(SERVICE_NAME);
  const prisma = new PrismaClient();
  const bus = new EventBus(requireEnv('RABBITMQ_URL'), SERVICE_NAME, logger);

  const repo = new PrismaInventoryRepository(prisma);
  const service = new InventoryService(repo, bus, logger);

  const app = createServiceApp({
    service: SERVICE_NAME,
    logger,
    routes: inventoryRoutes(service),
    readiness: { database: () => repo.ping(), rabbitmq: () => bus.isConnected }
  });

  await prisma.$connect();
  await bus.connect();
  await registerConsumers(bus, service, new PrismaIdempotencyStore(prisma));

  const port = intEnv('PORT', 3002);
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

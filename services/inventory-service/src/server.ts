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

  // Shortage forecast: every hour (and shortly after start), at most one announcement a week per type.
  const runForecast = () =>
    service
      .runShortageForecast()
      .then((n) => n > 0 && logger.info({ announced: n }, 'Shortage forecast announced'))
      .catch((err) => logger.error({ err }, 'Forecast job failed'));
  const forecastTimer = setInterval(runForecast, intEnv('FORECAST_INTERVAL_MS', 3_600_000));
  forecastTimer.unref();
  setTimeout(runForecast, 10_000).unref();

  const port = intEnv('PORT', 3002);
  const server = app.listen(port, () => logger.info({ port }, `${SERVICE_NAME} listening`));

  const shutdown = async () => {
    logger.info('Shutting down');
    clearInterval(forecastTimer);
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

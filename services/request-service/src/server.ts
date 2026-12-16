import { PrismaClient } from '../generated/prisma';
import { createLogger, createServiceApp, intEnv, requireEnv, ResilientClient } from '@bloodlink/common';
import { EventBus } from '@bloodlink/events';
import { PrismaIdempotencyStore, PrismaRequestRepository } from './prismaRepository';
import { RequestService, SERVICE_NAME } from './service';
import { requestRoutes } from './routes';
import { registerConsumers } from './consumers';
import { HttpCenterDirectory, HttpDonorDirectory, HttpMatchingClient } from './clients';
import { Router } from 'express';
import { CommunityService } from './communityService';
import { communityRoutes } from './communityRoutes';
import { PrismaCommunityRepository } from './communityPrisma';

async function main() {
  const logger = createLogger(SERVICE_NAME);
  const prisma = new PrismaClient();
  const bus = new EventBus(requireEnv('RABBITMQ_URL'), SERVICE_NAME, logger);

  const inventory = new ResilientClient('inventory-service', {
    baseURL: requireEnv('INVENTORY_SERVICE_URL')
  });
  const matchingUrl = process.env.MATCHING_SERVICE_URL;
  const matching = new HttpMatchingClient(
    matchingUrl ? new ResilientClient('matching-service', { baseURL: matchingUrl, timeoutMs: 3000 }) : null
  );
  if (!matchingUrl) logger.warn('MATCHING_SERVICE_URL not set: requests are created but no donor is alerted');

  const repo = new PrismaRequestRepository(prisma);
  const centers = new HttpCenterDirectory(inventory);
  const service = new RequestService(repo, centers, matching, bus, logger);
  const donors = new HttpDonorDirectory(
    new ResilientClient('donor-service', { baseURL: requireEnv('DONOR_SERVICE_URL') })
  );
  const community = new CommunityService(
    new PrismaCommunityRepository(prisma),
    centers,
    donors,
    matching,
    bus,
    logger
  );

  const app = createServiceApp({
    service: SERVICE_NAME,
    logger,
    routes: Router().use(requestRoutes(service)).use(communityRoutes(community)),
    readiness: { database: () => repo.ping(), rabbitmq: () => bus.isConnected }
  });

  await prisma.$connect();
  await bus.connect();
  await registerConsumers(bus, service, new PrismaIdempotencyStore(prisma));

  // R-03: close requests whose deadline has passed.
  const everyMs = intEnv('EXPIRY_CHECK_INTERVAL_MS', 60_000);
  const timer = setInterval(() => {
    service.expireOverdue().catch((err) => logger.error({ err }, 'Expiry job failed'));
    community.expireOverdue().catch((err) => logger.error({ err }, 'Community expiry job failed'));
  }, everyMs);
  timer.unref();

  const port = intEnv('PORT', 3003);
  const server = app.listen(port, () => logger.info({ port }, `${SERVICE_NAME} listening`));

  const shutdown = async () => {
    clearInterval(timer);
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

import express, { Express, Router } from 'express';
import pinoHttp from 'pino-http';
import type { Logger } from 'pino';
import { authContext, correlationId } from './middleware';
import { errorHandler, notFoundHandler } from './errors';
import { initMetrics, metricsMiddleware, metricsRouter } from './metrics';

export type HealthCheck = () => Promise<boolean> | boolean;

export interface ServiceAppOptions {
  service: string;
  logger: Logger;
  /** Mounted at the root of the service, e.g. a router with /donors routes. */
  routes: Router;
  /** Named dependency checks reported by GET /health/ready. */
  readiness?: Record<string, HealthCheck>;
}

/**
 * Standard Express app for every BloodLink microservice:
 * correlation id, structured logs, auth context from gateway headers,
 * /health, /health/ready, /metrics, JSON errors.
 */
export function createServiceApp(opts: ServiceAppOptions): Express {
  initMetrics(opts.service);
  const app = express();
  app.disable('x-powered-by');
  app.use(correlationId);
  app.use(
    pinoHttp({
      logger: opts.logger,
      customProps: (req) => ({ correlationId: req.correlationId }),
      autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/metrics' }
    })
  );
  app.use(metricsMiddleware);
  app.use(express.json({ limit: '100kb' }));
  app.use(authContext);

  app.get('/health', (_req, res) => {
    res.json({ status: 'UP', service: opts.service });
  });
  app.get('/health/ready', async (_req, res) => {
    const checks: Record<string, 'UP' | 'DOWN'> = {};
    for (const [name, check] of Object.entries(opts.readiness ?? {})) {
      try {
        checks[name] = (await check()) ? 'UP' : 'DOWN';
      } catch {
        checks[name] = 'DOWN';
      }
    }
    const up = Object.values(checks).every((c) => c === 'UP');
    res.status(up ? 200 : 503).json({ status: up ? 'UP' : 'DOWN', service: opts.service, checks });
  });
  app.use(metricsRouter());

  app.use(opts.routes);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

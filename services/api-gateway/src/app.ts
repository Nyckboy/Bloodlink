import express, { Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import pinoHttp from 'pino-http';
import { createProxyMiddleware, type RequestHandler as ProxyHandler } from 'http-proxy-middleware';
import {
  correlationId,
  errorHandler,
  HttpError,
  initMetrics,
  Logger,
  metricsMiddleware,
  metricsRouter,
  notFoundHandler
} from '@bloodlink/common';
import { GatewayConfig } from './config';
import { authenticate, stripIdentityHeaders, TokenVerifier } from './auth';

/**
 * Socket.IO tunnel to notification-service (live notifications). The gateway does not
 * authenticate it: the token travels in the Socket.IO handshake and notification-service verifies it.
 */
export function createSocketProxy(target: string): ProxyHandler {
  return createProxyMiddleware({ target, changeOrigin: true, ws: true, pathFilter: '/socket.io' });
}

export function createGateway(
  config: GatewayConfig,
  verify: TokenVerifier,
  logger: Logger,
  socketProxy?: ProxyHandler
): Express {
  initMetrics('api-gateway');
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(cors({ origin: config.corsOrigins, credentials: false, exposedHeaders: ['x-correlation-id'] }));
  app.use(correlationId);
  app.use(
    pinoHttp({
      logger,
      customProps: (req) => ({ correlationId: req.correlationId }),
      autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/metrics' }
    })
  );
  app.use(metricsMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'UP', service: 'api-gateway', routes: config.routes.map((r) => r.prefix) });
  });
  app.use(metricsRouter());
  if (socketProxy) app.use(socketProxy);

  app.use(
    '/api',
    rateLimit({
      windowMs: 60_000,
      limit: config.rateLimitPerMinute,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      handler: (_req, _res, next) => next(new HttpError(429, 'Too many requests', 'RATE_LIMITED'))
    })
  );

  const isPublic = (url: string) => {
    const path = url.split('?')[0];
    return config.routes.some(
      (r) =>
        path.startsWith(r.prefix + '/') && r.publicPaths?.some((re) => re.test(path.slice(r.prefix.length)))
    );
  };
  app.use('/api', stripIdentityHeaders, authenticate(verify, isPublic));

  for (const route of config.routes) {
    app.use(
      route.prefix,
      createProxyMiddleware({
        target: route.target,
        changeOrigin: true,
        xfwd: true,
        proxyTimeout: 10_000,
        // Express strips the mount prefix: /api/donors/me -> /me -> /donors/me
        pathRewrite: (path) => route.servicePath + (path === '/' ? '' : path),
        on: {
          error: (err, req, res) => {
            const r = res as express.Response;
            req.log?.error({ err, target: route.target }, 'Upstream error');
            if (!r.headersSent) {
              r.status(502).json({
                error: {
                  code: 'BAD_GATEWAY',
                  message: 'Service temporarily unavailable',
                  correlationId: (req as express.Request).correlationId
                }
              });
            }
          }
        }
      })
    );
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

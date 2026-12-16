import { intEnv, requireEnv } from '@bloodlink/common';

export interface RouteConfig {
  /** Public path prefix, e.g. /api/donors */
  prefix: string;
  /** Internal service base URL, e.g. http://donor-service:3000 */
  target: string;
  /** Path on the service that replaces the prefix, e.g. /donors */
  servicePath: string;
  /** Paths (relative to prefix) reachable without a token, e.g. public request pages (R-04). */
  publicPaths?: RegExp[];
}

export interface GatewayConfig {
  port: number;
  issuer: string;
  jwksUrl: string;
  allowedClients: string[];
  corsOrigins: string[];
  rateLimitPerMinute: number;
  routes: RouteConfig[];
  /** notification-service URL for the Socket.IO tunnel (/socket.io), if enabled. */
  socketTarget: string | null;
}

/**
 * Route table. A route is only enabled when its service URL is set, so services
 * can be added one sprint at a time without touching the gateway code.
 */
const ROUTE_TABLE: { prefix: string; env: string; servicePath: string; publicPaths?: RegExp[] }[] = [
  { prefix: '/api/donors', env: 'DONOR_SERVICE_URL', servicePath: '/donors' },
  { prefix: '/api/centers', env: 'INVENTORY_SERVICE_URL', servicePath: '/centers' },
  { prefix: '/api/stocks', env: 'INVENTORY_SERVICE_URL', servicePath: '/stocks' },
  {
    prefix: '/api/requests',
    env: 'REQUEST_SERVICE_URL',
    servicePath: '/requests',
    publicPaths: [/^\/public\//]
  },
  { prefix: '/api/community', env: 'REQUEST_SERVICE_URL', servicePath: '/community' },
  { prefix: '/api/notifications', env: 'NOTIFICATION_SERVICE_URL', servicePath: '/notifications' },
  { prefix: '/api/rewards', env: 'REWARD_SERVICE_URL', servicePath: '/rewards' }
];

export function loadConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig {
  const routes = ROUTE_TABLE.filter((r) => env[r.env]).map((r) => ({
    prefix: r.prefix,
    target: env[r.env]!,
    servicePath: r.servicePath,
    publicPaths: r.publicPaths
  }));
  return {
    port: intEnv('PORT', 8000),
    issuer: requireEnv('KEYCLOAK_ISSUER', 'http://localhost:8080/realms/bloodlink'),
    jwksUrl: requireEnv(
      'KEYCLOAK_JWKS_URL',
      'http://localhost:8080/realms/bloodlink/protocol/openid-connect/certs'
    ),
    allowedClients: (env.KEYCLOAK_ALLOWED_CLIENTS ?? 'bloodlink-web').split(',').map((s) => s.trim()),
    corsOrigins: (env.CORS_ORIGINS ?? 'http://localhost:5173').split(',').map((s) => s.trim()),
    rateLimitPerMinute: intEnv('RATE_LIMIT_PER_MINUTE', 300),
    routes,
    socketTarget: env.NOTIFICATION_SERVICE_URL || null
  };
}

/**
 * Routing table of the API gateway: public path prefix -> owning microservice.
 * The paths are exactly the ones of the former monolith, so the web app did not change.
 * First match wins (most specific first).
 */
const ROUTES = [
  // identity
  { prefix: '/api/auth', service: 'auth' },

  // community requests (peer-to-peer): request-service; the list of centers is inventory data
  { prefix: '/api/community/centers', service: 'inventory' },
  { prefix: '/api/community', service: 'request' },

  // public landing page
  { prefix: '/api/platform/public/config', service: 'donor' },
  { prefix: '/api/platform/public/overview', service: 'inventory' },

  // notifications & free web push
  { prefix: '/api/platform/notifications', service: 'notification' },
  { prefix: '/api/platform/push', service: 'notification' },

  // donor space
  { prefix: '/api/platform/donor/alerts', service: 'request' },
  { prefix: '/api/platform/donor', service: 'donor' },

  // center workspace
  { prefix: '/api/platform/center/overview', service: 'inventory' },
  { prefix: '/api/platform/center/stock', service: 'inventory' },
  { prefix: '/api/platform/center/requests', service: 'request' },
  { prefix: '/api/platform/center/responses', service: 'request' },
  { prefix: '/api/platform/center/community-responses', service: 'request' },
  { prefix: '/api/platform/center/community', service: 'request' },
  { prefix: '/api/platform/center/donors', service: 'donor' },
  { prefix: '/api/platform/center/appointments', service: 'donor' },

  // national administration
  { prefix: '/api/platform/admin/overview', service: 'audit' },
  { prefix: '/api/platform/admin/audit.csv', service: 'audit' },
  { prefix: '/api/platform/admin/centers', service: 'inventory' },
  { prefix: '/api/platform/admin/moderation', service: 'request' }
];

// Reachable without a session.
const PUBLIC = [
  { method: 'POST', path: '/api/auth/register' },
  { method: 'POST', path: '/api/auth/login' },
  { method: 'POST', path: '/api/auth/logout' },
  { method: 'POST', path: '/api/auth/forgot-password' },
  { method: 'POST', path: '/api/auth/reset-password' },
  { method: 'GET', path: '/api/platform/public/config' },
  { method: 'GET', path: '/api/platform/public/overview' },
  { method: 'GET', path: '/api/platform/push/key' },
  { method: 'GET', path: '/api/community/public' }
];

// Coarse role guard at the edge (each service checks again: defense in depth).
const ROLE_GUARDS = [
  { prefix: '/api/platform/center', roles: ['CENTER_AGENT', 'ADMIN'] },
  { prefix: '/api/platform/donor', roles: ['DONOR'] },
  { prefix: '/api/platform/admin', roles: ['ADMIN'] }
];

const matches = (path, prefix) => path === prefix || path.startsWith(prefix + '/');

function resolveRoute(path) {
  return ROUTES.find(r => matches(path, r.prefix)) || null;
}

function isPublic(method, path) {
  return PUBLIC.some(p => p.method === method && p.path === path);
}

function rolesFor(path) {
  const guard = ROLE_GUARDS.find(g => matches(path, g.prefix));
  return guard ? guard.roles : null;
}

module.exports = { ROUTES, PUBLIC, ROLE_GUARDS, resolveRoute, isPublic, rolesFor };

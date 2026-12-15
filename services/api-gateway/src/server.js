const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const { config, runIfMain } = require('@bloodlink/shared');
const { resolveRoute, isPublic, rolesFor } = require('./config/routes');
const { proxy } = require('./services/proxy');
const { securityHeaders, authLimiter, postLimiter, apiLimiter, checkSecrets } = require('./config/security');

/**
 * api-gateway — port 3000 (single entry point of the platform)
 *  - serves the web app (PWA) from /public
 *  - security headers (CSP), CORS, rate limiting
 *  - verifies the JWT ONCE and forwards the identity to the services
 *  - routes every /api path to the microservice that owns it
 *  - /api/health aggregates the health of all services
 * It holds no business logic and no database.
 */
const JWT_SECRET = () => process.env.JWT_SECRET || 'bloodlink-pfa-jwt-secret-2026';
const PUBLIC_DIR = path.join(__dirname, '../public');

function extractToken(req) {
  const h = req.headers.authorization;
  if (h && h.startsWith('Bearer ')) return h.slice(7);
  return (req.cookies && req.cookies.bloodlink_token) || null;
}

function authenticate(req, res, next) {
  req.correlationId = crypto.randomUUID();
  res.setHeader('x-correlation-id', req.correlationId);
  req.user = null;
  const urlPath = req.originalUrl.split('?')[0];
  const token = extractToken(req);
  if (token) {
    try {
      const claims = jwt.verify(token, JWT_SECRET());
      req.user = { id: claims.userId, role: claims.role, nom: claims.nom || '', email: claims.email, center_id: claims.center_id || null };
    } catch {
      req.user = null;
    }
  }
  if (!req.user && !isPublic(req.method, urlPath)) {
    return res.status(401).json({
      success: false,
      message: token ? 'Session expired. Please sign in again.' : 'Authentication required. Please sign in.'
    });
  }
  const roles = rolesFor(urlPath);
  if (roles && req.user && !roles.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'Access forbidden for your account role.' });
  }
  next();
}

async function healthOf(name) {
  const started = Date.now();
  try {
    const r = await fetch(`${config.urls[name]}/health`, { signal: AbortSignal.timeout(1500) });
    const body = await r.json();
    return { service: `${name}-service`, status: r.ok ? 'up' : 'down', ms: Date.now() - started, bus: body.bus || null };
  } catch {
    return { service: `${name}-service`, status: 'down', ms: Date.now() - started };
  }
}

function createGateway() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use(cors({ origin: true, credentials: true }));
  app.use(cookieParser());

  app.get('/api/health', async (req, res) => {
    const services = await Promise.all(Object.keys(config.urls).map(healthOf));
    const allUp = services.every(s => s.status === 'up');
    res.status(allUp ? 200 : 207).json({
      status: allUp ? 'ok' : 'degraded',
      service: 'api-gateway',
      services,
      timestamp: new Date().toISOString()
    });
  });

  app.use('/api', apiLimiter);
  app.post(['/api/auth/login', '/api/auth/register', '/api/auth/forgot-password', '/api/auth/reset-password'], authLimiter);
  app.post(['/api/community', /^\/api\/community\/[^/]+\/report$/], postLimiter);

  app.use('/api', authenticate, (req, res) => {
    const route = resolveRoute(req.originalUrl.split('?')[0]);
    if (!route) return res.status(404).json({ success: false, message: 'Unknown API route.' });
    return proxy(route.service)(req, res);
  });

  app.use(express.static(PUBLIC_DIR, {
    setHeaders: res => res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  }));

  // SPA fallback
  app.use((req, res, next) => {
    if (path.extname(req.path)) return next();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) console.error('[gateway]', err);
    res.status(status).json({ success: false, message: status < 500 ? 'Invalid request.' : 'Server error. Please try again.' });
  });

  return app;
}

const gateway = {
  name: 'api-gateway',
  app: createGateway(),
  server: null,
  async start({ port } = {}) {
    checkSecrets();
    const p = port || Number(process.env.PORT) || 3000;
    await new Promise(resolve => { gateway.server = gateway.app.listen(p, resolve); });
    if (process.env.NODE_ENV !== 'test') console.log(`[api-gateway] BloodLink running at http://localhost:${p}`);
  },
  async stop() {
    if (gateway.server) await new Promise(r => gateway.server.close(() => r()));
    gateway.server = null;
  }
};

runIfMain(module, gateway);
module.exports = gateway;

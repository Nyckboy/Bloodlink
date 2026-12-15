const crypto = require('crypto');
const config = require('./config');

/**
 * Identity propagation (cahier §6): only the API gateway checks the JWT.
 * It forwards the caller as trusted headers, signed by a shared internal token
 * so that a request reaching a service directly cannot forge an identity.
 */
const HEADERS = {
  token: 'x-internal-token',
  id: 'x-user-id',
  role: 'x-user-role',
  name: 'x-user-name',
  email: 'x-user-email',
  center: 'x-center-id',
  correlation: 'x-correlation-id'
};

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function isInternalCall(req) {
  return safeEqual(req.headers[HEADERS.token], config.INTERNAL_TOKEN);
}

/** Reads the identity forwarded by the gateway (or by another service). */
function identity(req, res, next) {
  req.correlationId = req.headers[HEADERS.correlation] || crypto.randomUUID();
  res.setHeader(HEADERS.correlation, req.correlationId);
  req.internal = isInternalCall(req);
  req.user = null;
  if (req.internal && req.headers[HEADERS.id]) {
    req.user = {
      id: Number(req.headers[HEADERS.id]),
      role: req.headers[HEADERS.role] || 'DONOR',
      nom: decodeURIComponent(req.headers[HEADERS.name] || ''),
      email: req.headers[HEADERS.email] || '',
      center_id: req.headers[HEADERS.center] ? Number(req.headers[HEADERS.center]) : null
    };
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Authentication required. Please sign in.' });
  }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please sign in.' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access forbidden for your account role.' });
    }
    next();
  };
}

/** Service-to-service routes (/internal/*): never reachable through the gateway. */
function requireInternal(req, res, next) {
  if (!req.internal) return res.status(403).json({ success: false, message: 'Internal route.' });
  next();
}

/** Headers to forward the current caller to another service. */
function forwardHeaders(user, correlationId) {
  const h = { [HEADERS.token]: config.INTERNAL_TOKEN };
  if (correlationId) h[HEADERS.correlation] = correlationId;
  if (user) {
    h[HEADERS.id] = String(user.id);
    h[HEADERS.role] = user.role;
    h[HEADERS.name] = encodeURIComponent(user.nom || '');
    if (user.email) h[HEADERS.email] = user.email;
    if (user.center_id) h[HEADERS.center] = String(user.center_id);
  }
  return h;
}

module.exports = { HEADERS, identity, requireAuth, requireRole, requireInternal, forwardHeaders, isInternalCall };

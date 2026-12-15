const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');

const isTest = process.env.NODE_ENV === 'test';

// Content Security Policy: only the free CDNs the page really uses.
// 'unsafe-inline' is still needed for the Tailwind CDN config and the inline onclick handlers;
// removing it is a follow-up once app.js is split into modules.
const securityHeaders = helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'script-src': ["'self'", "'unsafe-inline'", 'https://cdn.tailwindcss.com', 'https://unpkg.com', 'https://cdnjs.cloudflare.com'],
      'script-src-attr': ["'unsafe-inline'"],
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://unpkg.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
      'img-src': ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org', 'https://unpkg.com'],
      'connect-src': ["'self'", 'http://localhost:4000'],
      'worker-src': ["'self'"],
      'upgrade-insecure-requests': null
    }
  },
  crossOriginEmbedderPolicy: false
});

function limiter(windowMinutes, max, message) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => isTest,
    message: { success: false, message }
  });
}

// Brute force protection on sign-in / sign-up.
const authLimiter = limiter(15, 20, 'Too many attempts. Please wait 15 minutes and try again.');
// Spam protection on public posting and reports.
const postLimiter = limiter(60, 30, 'Too many actions in a short time. Please try again later.');
// Generic ceiling for the whole API.
const apiLimiter = limiter(1, 300, 'Too many requests. Please slow down.');

function checkSecrets() {
  const secret = process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production' && (!secret || secret.length < 32)) {
    throw new Error('JWT_SECRET must be set (32+ characters) in production.');
  }
  if (!secret && !isTest) {
    console.warn('[security] JWT_SECRET is not set: using the development secret. Set it before deploying.');
  }
}

// Small dependency-free validators used by controllers.
const validate = {
  email: v => typeof v === 'string' && /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(v.trim()),
  phone: v => typeof v === 'string' && /^[+0-9 ()-]{8,20}$/.test(v.trim()),
  text: (v, max = 500) => typeof v === 'string' && v.trim().length > 0 && v.length <= max,
  int: (v, min, max) => Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max
};

module.exports = { securityHeaders, authLimiter, postLimiter, apiLimiter, checkSecrets, validate };

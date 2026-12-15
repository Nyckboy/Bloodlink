const http = require('http');
const { config, identity } = require('@bloodlink/shared');

const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'host'];
const IDENTITY_HEADERS = Object.values(identity.HEADERS);

/**
 * Streams the request to the owning service (no body parsing in the gateway).
 * Identity headers sent by the browser are dropped: only the gateway may set them.
 */
function proxy(serviceName, { timeoutMs = 15000 } = {}) {
  return (req, res) => {
    const target = new URL(config.urls[serviceName]);
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (HOP_BY_HOP.includes(k) || IDENTITY_HEADERS.includes(k)) continue;
      headers[k] = v;
    }
    Object.assign(headers, identity.forwardHeaders(req.user, req.correlationId));
    headers['x-forwarded-for'] = req.ip;
    headers['x-forwarded-host'] = req.headers.host || '';

    const upstream = http.request(
      { hostname: target.hostname, port: target.port, method: req.method, path: req.originalUrl, headers, timeout: timeoutMs },
      upstreamRes => {
        const out = { ...upstreamRes.headers };
        HOP_BY_HOP.forEach(h => delete out[h]);
        res.writeHead(upstreamRes.statusCode, out);
        upstreamRes.pipe(res);
      }
    );
    upstream.on('timeout', () => upstream.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    upstream.on('error', err => {
      if (res.headersSent) return res.end();
      const timeout = err.code === 'ETIMEDOUT';
      console.warn(`[gateway] ${serviceName} ${timeout ? 'timed out' : 'unreachable'} for ${req.method} ${req.originalUrl}`);
      res.status(timeout ? 504 : 503).json({
        success: false,
        service: `${serviceName}-service`,
        message: 'A BloodLink service is temporarily unavailable. Please try again in a moment.'
      });
    });
    req.pipe(upstream);
  };
}

module.exports = { proxy };

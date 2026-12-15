const { forwardHeaders } = require('./identity');

/**
 * Resilient REST client between services (cahier §7):
 *  - timeout on every call (default 3 s),
 *  - retry with backoff on network errors and 5xx (GET only by default: safe to repeat),
 *  - circuit breaker: after 5 failures in a row the target is considered down for 15 s
 *    and calls fail fast, so one slow service cannot freeze the whole platform.
 * Built on the global fetch of Node 20: no extra dependency.
 */
class ServiceError extends Error {
  constructor(message, { status = 503, body = null, service = '' } = {}) {
    super(message);
    this.status = status;
    this.body = body;
    this.service = service;
  }
}

function createBreaker({ threshold = 5, cooldownMs = 15000 } = {}) {
  let failures = 0;
  let openedAt = 0;
  return {
    canPass() {
      if (failures < threshold) return true;
      if (Date.now() - openedAt >= cooldownMs) return true; // half-open: let one try through
      return false;
    },
    success() {
      failures = 0;
      openedAt = 0;
    },
    failure() {
      failures += 1;
      if (failures >= threshold) openedAt = Date.now();
    },
    get state() {
      if (failures < threshold) return 'CLOSED';
      return Date.now() - openedAt >= cooldownMs ? 'HALF_OPEN' : 'OPEN';
    }
  };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

function createClient(name, baseUrl, { timeoutMs = 3000, retries = 2 } = {}) {
  const breaker = createBreaker();

  async function call(method, path, { body, user, correlationId, query, retry } = {}) {
    if (!breaker.canPass()) {
      throw new ServiceError(`${name} is unavailable (circuit open).`, { service: name });
    }
    const qs = query
      ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null)).toString()
      : '';
    const url = `${typeof baseUrl === 'function' ? baseUrl() : baseUrl}${path}${qs}`;
    const attempts = 1 + (retry ?? (method === 'GET' ? retries : 0));
    let lastErr;

    for (let i = 0; i < attempts; i++) {
      if (i > 0) await sleep(150 * 2 ** (i - 1));
      try {
        const res = await fetch(url, {
          method,
          headers: { 'content-type': 'application/json', ...forwardHeaders(user, correlationId) },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs)
        });
        const text = await res.text();
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
        if (res.status >= 500) {
          lastErr = new ServiceError((data && data.message) || `${name} error ${res.status}`, { status: res.status, body: data, service: name });
          continue;
        }
        breaker.success();
        if (res.status >= 400) {
          // A business refusal (4xx) is a valid answer: the caller decides what to do with it.
          throw new ServiceError((data && data.message) || `${name} refused the request`, { status: res.status, body: data, service: name });
        }
        return data;
      } catch (err) {
        if (err instanceof ServiceError && err.status < 500) throw err;
        lastErr = err instanceof ServiceError ? err : new ServiceError(`${name} is unreachable.`, { service: name });
      }
    }
    breaker.failure();
    throw lastErr;
  }

  return {
    name,
    breaker,
    get: (path, opts) => call('GET', path, opts),
    post: (path, body, opts = {}) => call('POST', path, { ...opts, body }),
    put: (path, body, opts = {}) => call('PUT', path, { ...opts, body }),
    del: (path, opts) => call('DELETE', path, opts)
  };
}

/** Graceful degradation: use a fallback value when a dependency is down. */
async function withFallback(promise, fallback, label = '') {
  try {
    return await promise;
  } catch (err) {
    if (label && process.env.NODE_ENV !== 'test') console.warn(`[degraded] ${label}: ${err.message}`);
    return typeof fallback === 'function' ? fallback(err) : fallback;
  }
}

module.exports = { createClient, createBreaker, withFallback, ServiceError };

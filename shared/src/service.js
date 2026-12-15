const path = require('path');
const express = require('express');
const { createDatabase } = require('./db');
const { createEventBus } = require('./events');
const { identity } = require('./identity');

/**
 * Microservice factory: every BloodLink service is built the same way
 * (same health check, same JSON errors, same identity handling), but owns
 * its routes, its database file, its event handlers and its scheduled jobs.
 *
 * ctx (passed everywhere): { name, run, get, all, exec, bus, publish, audit }
 */
function createService({ name, dir, defaultPort, schema, seed, routes, subscribe, jobs }) {
  const ctx = { name, db: null, bus: null };
  const call = method => (...args) => {
    if (!ctx.db) throw new Error(`${name}: database not opened (call start() first)`);
    return ctx.db[method](...args);
  };
  ctx.run = call('run');
  ctx.get = call('get');
  ctx.all = call('all');
  ctx.exec = call('exec');
  ctx.publish = (type, payload, opts) => ctx.bus.publish(type, payload, opts);
  // Compliance trail (Law 09-08 / CNDP): every service reports its sensitive actions to audit-service.
  ctx.audit = (user, action, details, correlationId) =>
    ctx.bus
      .publish('audit.logged', {
        actor_name: (user && user.nom) || 'system',
        actor_role: (user && user.role) || 'SYSTEM',
        action,
        details,
        service: name
      }, { correlationId })
      .catch(err => console.error(`[${name}] audit publish failed:`, err.message));

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '50kb' }));
  app.use(identity);

  app.get('/health', async (req, res) => {
    let bus = null;
    try { bus = ctx.bus ? await ctx.bus.stats() : null; } catch { bus = null; }
    res.json({ status: 'ok', service: name, bus, timestamp: new Date().toISOString() });
  });

  if (routes) routes(app, ctx);

  app.use((req, res) => res.status(404).json({ success: false, message: 'Not found.' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(`[${name}]`, err);
    res.status(status >= 400 && status < 600 ? status : 500).json({
      success: false,
      message: status === 413 ? 'Request too large.' : status < 500 ? 'Invalid request.' : 'Server error. Please try again.'
    });
  });

  let server = null;
  const timers = [];

  async function start({ port, listen = true } = {}) {
    const dataDir = process.env.DATA_DIR || path.join(dir, 'data');
    ctx.db = createDatabase(path.join(dataDir, `${name}.db`));
    ctx.bus = createEventBus({ service: name, database: ctx.db });
    await ctx.bus.init();
    if (schema) await schema(ctx);
    if (subscribe) subscribe(ctx.bus, ctx);
    await ctx.bus.start();
    if (seed) await seed(ctx);
    if (listen) {
      const p = port || Number(process.env.PORT) || defaultPort;
      await new Promise(resolve => {
        server = app.listen(p, () => resolve());
      });
      if (process.env.NODE_ENV !== 'test') console.log(`[${name}] listening on http://localhost:${p}`);
    }
    if (jobs && process.env.NODE_ENV !== 'test') {
      for (const { every, run } of jobs(ctx)) {
        const tick = () => run().catch(err => console.error(`[${name}] job error:`, err.message));
        setTimeout(tick, 3000).unref();
        const t = setInterval(tick, every);
        t.unref();
        timers.push(t);
      }
    }
    return ctx;
  }

  async function stop() {
    timers.forEach(clearInterval);
    if (server) await new Promise(r => server.close(() => r()));
    if (ctx.bus) await ctx.bus.stop();
    if (ctx.db) await ctx.db.close();
    server = null;
    ctx.db = null;
  }

  return { name, app, ctx, start, stop };
}

/** Wraps an async controller: unexpected errors become a clean 500, ServiceError keeps its status. */
function handler(fn, label) {
  return async (req, res, next) => {
    try {
      await fn(req, res, next);
    } catch (err) {
      if (err && err.service) {
        // A dependency refused or is down: report it without leaking internals.
        const status = err.status && err.status < 500 ? err.status : 503;
        return res.status(status).json({
          success: false,
          message: status === 503 ? 'A BloodLink service is temporarily unavailable. Please try again in a moment.' : err.message
        });
      }
      console.error(`${label || 'handler'} error:`, err);
      return res.status(500).json({ success: false, message: 'Server error. Please try again.' });
    }
  };
}

function runIfMain(mod, service) {
  if (require.main === mod) {
    service.start().catch(err => {
      console.error(`Failed to start ${service.name}:`, err);
      process.exit(1);
    });
    const shutdown = () => service.stop().finally(() => process.exit(0));
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }
}

module.exports = { createService, handler, runIfMain };

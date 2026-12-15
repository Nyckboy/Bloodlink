const crypto = require('crypto');
const config = require('./config');

/**
 * Asynchronous communication between services (cahier §7).
 *
 *  - Topic exchange "bloodlink.events": the routing key is the event type (donation.confirmed, stock.low…).
 *  - Each service owns ONE durable queue "<service>.events" bound to the types it consumes.
 *  - Transactional outbox: publish() first writes the event to the service's own database,
 *    a relay then sends it to RabbitMQ. If the broker is down, nothing is lost: the relay retries.
 *  - Idempotent consumers: the eventId is stored in processed_events, a redelivered event is skipped.
 *  - Dead letters: an event that fails twice goes to "<service>.dlq" through the "bloodlink.dlx" exchange.
 *
 * Envelope: { eventId, type, occurredAt, source, correlationId, payload }
 *
 * Two drivers: "amqp" (RabbitMQ, the real thing) and "memory" (all services in one process, for tests).
 */

const EXCHANGE = 'bloodlink.events';
const DLX = 'bloodlink.dlx';

// ---------------------------------------------------------------------------
// In-memory hub (tests): same semantics, no broker.
// ---------------------------------------------------------------------------
function memoryHub() {
  if (!globalThis.__bloodlinkHub) {
    const hub = {
      consumers: new Map(),
      relays: new Set(),
      pending: 0,
      deliver(envelope) {
        for (const consumer of hub.consumers.values()) {
          if (!consumer.types.has(envelope.type)) continue;
          hub.pending++;
          setImmediate(async () => {
            try {
              await consumer.handle(JSON.parse(JSON.stringify(envelope)));
            } catch (err) {
              console.error(`[bus:memory] ${consumer.service} failed on ${envelope.type}:`, err.message);
            } finally {
              hub.pending--;
            }
          });
        }
      },
      /** Resolves when every outbox is flushed and every handler has finished. */
      async idle(timeoutMs = 5000) {
        const start = Date.now();
        for (;;) {
          for (const relay of hub.relays) await relay();
          await new Promise(r => setImmediate(r));
          let outstanding = hub.pending;
          if (outstanding === 0) {
            await new Promise(r => setTimeout(r, 5));
            for (const relay of hub.relays) await relay();
            outstanding = hub.pending;
            if (outstanding === 0) return;
          }
          if (Date.now() - start > timeoutMs) throw new Error('event bus did not become idle');
          await new Promise(r => setTimeout(r, 5));
        }
      }
    };
    globalThis.__bloodlinkHub = hub;
  }
  return globalThis.__bloodlinkHub;
}

function createEventBus({ service, database, logger = console }) {
  const handlers = new Map(); // type -> [fn]
  const driverName = config.BUS_DRIVER;
  let channel = null;
  let connection = null;
  let relayTimer = null;
  let relaying = null;
  let stopped = false;
  let connected = false;

  async function init() {
    await database.exec(`
      CREATE TABLE IF NOT EXISTS outbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT UNIQUE NOT NULL,
        type TEXT NOT NULL,
        envelope TEXT NOT NULL,
        attempts INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        sent_at DATETIME
      );
      CREATE INDEX IF NOT EXISTS idx_outbox_pending ON outbox(sent_at, id);
      CREATE TABLE IF NOT EXISTS processed_events (
        event_id TEXT PRIMARY KEY,
        type TEXT,
        processed_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);
  }

  /** Writes the event to the outbox (same database as the business data), then nudges the relay. */
  async function publish(type, payload = {}, { correlationId } = {}) {
    const envelope = {
      eventId: crypto.randomUUID(),
      type,
      occurredAt: new Date().toISOString(),
      source: service,
      correlationId: correlationId || crypto.randomUUID(),
      payload
    };
    await database.run(`INSERT INTO outbox (event_id, type, envelope) VALUES (?, ?, ?)`, [
      envelope.eventId,
      type,
      JSON.stringify(envelope)
    ]);
    kick();
    return envelope;
  }

  async function sendToBroker(envelope) {
    if (driverName === 'memory') {
      memoryHub().deliver(envelope);
      return;
    }
    if (!channel || !connected) throw new Error('broker not connected');
    channel.publish(EXCHANGE, envelope.type, Buffer.from(JSON.stringify(envelope)), {
      persistent: true,
      contentType: 'application/json',
      messageId: envelope.eventId,
      correlationId: envelope.correlationId,
      type: envelope.type,
      appId: service
    });
    await channel.waitForConfirms();
  }

  /** Outbox relay: sends pending events in order; safe to call concurrently (single flight). */
  function relay() {
    if (relaying) return relaying;
    relaying = (async () => {
      try {
        for (;;) {
          const rows = await database.all(`SELECT id, envelope FROM outbox WHERE sent_at IS NULL ORDER BY id LIMIT 50`);
          if (!rows.length) break;
          for (const row of rows) {
            try {
              await sendToBroker(JSON.parse(row.envelope));
              await database.run(`UPDATE outbox SET sent_at = CURRENT_TIMESTAMP, attempts = attempts + 1 WHERE id = ?`, [row.id]);
            } catch (err) {
              await database.run(`UPDATE outbox SET attempts = attempts + 1 WHERE id = ?`, [row.id]).catch(() => {});
              return; // broker down: keep the order, retry on the next tick
            }
          }
        }
      } catch (err) {
        if (!stopped) logger.error(`[bus] ${service} relay error:`, err.message);
      } finally {
        relaying = null;
      }
    })();
    return relaying;
  }

  function kick() {
    if (!stopped) setImmediate(() => relay());
  }

  function subscribe(types, handler) {
    for (const type of [].concat(types)) {
      if (!handlers.has(type)) handlers.set(type, []);
      handlers.get(type).push(handler);
    }
  }

  /** Runs the handlers once per eventId (idempotent consumer). */
  async function handle(envelope) {
    const done = await database.get(`SELECT 1 AS ok FROM processed_events WHERE event_id = ?`, [envelope.eventId]);
    if (done) return 'duplicate';
    for (const fn of handlers.get(envelope.type) || []) {
      await fn(envelope.payload, envelope);
    }
    await database.run(`INSERT OR IGNORE INTO processed_events (event_id, type) VALUES (?, ?)`, [envelope.eventId, envelope.type]);
    return 'processed';
  }

  async function connectAmqp() {
    const amqp = require('amqplib');
    const queue = `${service}.events`;
    const dlq = `${service}.dlq`;
    for (let attempt = 1; !stopped; attempt++) {
      try {
        connection = await amqp.connect(config.RABBITMQ_URL);
        channel = await connection.createConfirmChannel();
        await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
        await channel.assertExchange(DLX, 'direct', { durable: true });
        await channel.assertQueue(dlq, { durable: true });
        await channel.bindQueue(dlq, DLX, service);
        await channel.assertQueue(queue, {
          durable: true,
          arguments: { 'x-dead-letter-exchange': DLX, 'x-dead-letter-routing-key': service }
        });
        for (const type of handlers.keys()) await channel.bindQueue(queue, EXCHANGE, type);
        await channel.prefetch(1); // in order, one at a time
        if (handlers.size) {
          await channel.consume(queue, async msg => {
            if (!msg) return;
            try {
              await handle(JSON.parse(msg.content.toString()));
              channel.ack(msg);
            } catch (err) {
              logger.error(`[bus] ${service} failed on ${msg.fields.routingKey}:`, err.message);
              // first failure: retry once; second failure: dead-letter queue
              channel.nack(msg, false, !msg.fields.redelivered);
            }
          });
        }
        connected = true;
        connection.on('close', () => {
          connected = false;
          channel = null;
          if (!stopped) {
            logger.warn(`[bus] ${service}: RabbitMQ connection lost, reconnecting…`);
            setTimeout(() => connectAmqp().catch(() => {}), 2000);
          }
        });
        connection.on('error', () => {});
        logger.log(`[bus] ${service} connected to RabbitMQ (queue ${queue}, ${handlers.size} event type(s))`);
        kick();
        return;
      } catch (err) {
        connected = false;
        if (attempt === 1 || attempt % 10 === 0) {
          logger.warn(`[bus] ${service}: RabbitMQ not reachable (${err.message}). Retrying… events stay in the outbox.`);
        }
        await new Promise(r => setTimeout(r, Math.min(5000, 500 * attempt)));
      }
    }
  }

  async function start() {
    stopped = false;
    if (driverName === 'memory') {
      const hub = memoryHub();
      hub.consumers.set(service, { service, types: new Set(handlers.keys()), handle });
      hub.relays.add(relay);
      connected = true;
    } else {
      connectAmqp().catch(err => logger.error(`[bus] ${service}:`, err.message));
    }
    relayTimer = setInterval(() => relay(), 2000);
    relayTimer.unref();
    kick();
  }

  async function stop() {
    stopped = true;
    clearInterval(relayTimer);
    if (relaying) await relaying.catch(() => {});
    if (driverName === 'memory') {
      const hub = memoryHub();
      hub.consumers.delete(service);
      hub.relays.delete(relay);
    }
    if (connection) await connection.close().catch(() => {});
    connected = false;
  }

  async function stats() {
    const pending = await database.get(`SELECT COUNT(*) AS n FROM outbox WHERE sent_at IS NULL`);
    return { driver: driverName, connected, pendingOutbox: pending.n, consumes: [...handlers.keys()] };
  }

  return { init, publish, subscribe, start, stop, relay, handle, stats };
}

module.exports = { createEventBus, memoryHub, EXCHANGE, DLX };

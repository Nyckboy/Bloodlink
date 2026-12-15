process.env.NODE_ENV = 'test';
process.env.BUS_DRIVER = 'memory';

const { createDatabase, createEventBus, memoryHub, createBreaker, createClient } = require('@bloodlink/shared');

/** The plumbing every service relies on: outbox, idempotent consumers, circuit breaker. */
describe('Event bus (outbox + idempotent consumer)', () => {
  let pubDb;
  let subDb;
  let publisher;
  let consumer;
  const received = [];

  beforeAll(async () => {
    pubDb = createDatabase(':memory:');
    subDb = createDatabase(':memory:');
    publisher = createEventBus({ service: 'test-publisher', database: pubDb });
    consumer = createEventBus({ service: 'test-consumer', database: subDb });
    await publisher.init();
    await consumer.init();
    consumer.subscribe('thing.happened', async payload => { received.push(payload.n); });
    await publisher.start();
    await consumer.start();
  });

  afterAll(async () => {
    await publisher.stop();
    await consumer.stop();
    await pubDb.close();
    await subDb.close();
  });

  test('a published event is written to the outbox, relayed, then delivered', async () => {
    const env = await publisher.publish('thing.happened', { n: 1 });
    expect(env).toMatchObject({ type: 'thing.happened', source: 'test-publisher' });
    expect(env.eventId).toMatch(/[0-9a-f-]{36}/);
    await memoryHub().idle();
    expect(received).toEqual([1]);
    const row = await pubDb.get('SELECT sent_at FROM outbox WHERE event_id = ?', [env.eventId]);
    expect(row.sent_at).toBeTruthy();
  });

  test('the same event delivered twice is processed once', async () => {
    const env = { eventId: 'fixed-id-1', type: 'thing.happened', payload: { n: 2 }, source: 'x', occurredAt: new Date().toISOString() };
    expect(await consumer.handle(env)).toBe('processed');
    expect(await consumer.handle(env)).toBe('duplicate');
    expect(received.filter(n => n === 2)).toHaveLength(1);
  });

  test('a failing handler does not mark the event as processed (it can be retried)', async () => {
    consumer.subscribe('thing.failed', async () => { throw new Error('boom'); });
    const env = { eventId: 'fail-1', type: 'thing.failed', payload: {}, source: 'x', occurredAt: new Date().toISOString() };
    await expect(consumer.handle(env)).rejects.toThrow('boom');
    expect(await subDb.get(`SELECT 1 FROM processed_events WHERE event_id = 'fail-1'`)).toBeUndefined();
  });
});

describe('Resilient REST client', () => {
  test('the circuit opens after repeated failures and fails fast', () => {
    const b = createBreaker({ threshold: 3, cooldownMs: 60000 });
    expect(b.state).toBe('CLOSED');
    b.failure(); b.failure(); b.failure();
    expect(b.state).toBe('OPEN');
    expect(b.canPass()).toBe(false);
    b.success();
    expect(b.state).toBe('CLOSED');
  });

  test('an unreachable service gives a 503 ServiceError, not a crash', async () => {
    const client = createClient('ghost-service', 'http://127.0.0.1:9', { timeoutMs: 300, retries: 0 });
    await expect(client.get('/x')).rejects.toMatchObject({ status: 503, service: 'ghost-service' });
  });
});

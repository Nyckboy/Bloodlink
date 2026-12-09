import http from 'node:http';
import { AddressInfo } from 'node:net';
import { ResilientClient } from './httpClient';
import { requireEnv, intEnv } from './config';

describe('ResilientClient', () => {
  let server: http.Server;
  let baseURL: string;
  let calls = 0;
  let failFirst = 0;
  let lastCorrelation: string | undefined;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      calls++;
      lastCorrelation = req.headers['x-correlation-id'] as string | undefined;
      if (req.url === '/down' || failFirst > 0) {
        failFirst = Math.max(0, failFirst - 1);
        res.writeHead(503).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((r) => server.listen(0, r));
    baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));
  beforeEach(() => {
    calls = 0;
  });

  it('returns data and forwards the correlation id', async () => {
    const c = new ResilientClient('t', { baseURL });
    expect(await c.get('/ok', { correlationId: 'cid' })).toEqual({ ok: true });
    expect(lastCorrelation).toBe('cid');
  });

  it('retries transient 5xx on idempotent requests', async () => {
    failFirst = 2;
    const c = new ResilientClient('t', { baseURL, retries: 2 });
    expect(await c.get('/ok')).toEqual({ ok: true });
    expect(calls).toBe(3);
  });

  it('opens the breaker after repeated failures and uses the fallback', async () => {
    const c = new ResilientClient('t', { baseURL, retries: 0, resetTimeoutMs: 60_000 });
    for (let i = 0; i < 6; i++) await c.withFallback(() => c.get('/down'), null);
    expect(c.breaker.opened).toBe(true);
    const before = calls;
    expect(
      await c.withFallback(
        () => c.get('/ok'),
        () => 'fallback'
      )
    ).toBe('fallback');
    expect(calls).toBe(before); // short-circuited, no network call
    c.breaker.shutdown();
  });
});

describe('config helpers', () => {
  it('reads required and integer env vars', () => {
    process.env.TEST_X = 'v';
    process.env.TEST_N = '42';
    expect(requireEnv('TEST_X')).toBe('v');
    expect(requireEnv('TEST_MISSING', 'd')).toBe('d');
    expect(() => requireEnv('TEST_MISSING')).toThrow(/TEST_MISSING/);
    expect(intEnv('TEST_N', 1)).toBe(42);
    expect(intEnv('TEST_MISSING', 7)).toBe(7);
    process.env.TEST_N = 'abc';
    expect(() => intEnv('TEST_N', 1)).toThrow();
  });
});

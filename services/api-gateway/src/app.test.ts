import http from 'node:http';
import { AddressInfo } from 'node:net';
import express from 'express';
import request from 'supertest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, KeyLike } from 'jose';
import { createLogger } from '@bloodlink/common';
import { createGateway, createSocketProxy } from './app';
import { createVerifier } from './auth';
import { GatewayConfig, loadConfig } from './config';

const ISSUER = 'http://localhost:8080/realms/bloodlink';

describe('api-gateway', () => {
  let upstream: http.Server;
  let upstreamUrl: string;
  let privateKey: KeyLike;
  let gateway: express.Express;

  async function token(claims: Record<string, unknown> = {}, opts: { exp?: string; iss?: string } = {}) {
    return new SignJWT({
      azp: 'bloodlink-web',
      realm_access: { roles: ['DONOR', 'offline_access'] },
      ...claims
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setSubject('user-123')
      .setIssuer(opts.iss ?? ISSUER)
      .setIssuedAt()
      .setExpirationTime(opts.exp ?? '5m')
      .sign(privateKey);
  }

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256' };

    // Fake donor-service echoing what it receives
    const svc = express();
    svc.use((req, res) => {
      res.json({ path: req.originalUrl, headers: req.headers });
    });
    upstream = svc.listen(0);
    upstreamUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;

    const config: GatewayConfig = {
      port: 0,
      issuer: ISSUER,
      jwksUrl: '',
      allowedClients: ['bloodlink-web'],
      corsOrigins: ['http://localhost:5173'],
      rateLimitPerMinute: 1000,
      routes: [
        { prefix: '/api/donors', target: upstreamUrl, servicePath: '/donors' },
        {
          prefix: '/api/requests',
          target: upstreamUrl,
          servicePath: '/requests',
          publicPaths: [/^\/public\//]
        },
        { prefix: '/api/down', target: 'http://127.0.0.1:1', servicePath: '/x' }
      ],
      socketTarget: upstreamUrl
    };
    const logger = createLogger('gateway-test');
    logger.level = 'silent';
    const verify = createVerifier({
      issuer: ISSUER,
      allowedClients: config.allowedClients,
      keys: createLocalJWKSet({ keys: [jwk] })
    });
    gateway = createGateway(config, verify, logger, createSocketProxy(upstreamUrl));
  });

  afterAll(() => new Promise<void>((r) => upstream.close(() => r())));

  it('tunnels /socket.io to notification-service without a bearer token (the handshake carries it)', async () => {
    const res = await request(gateway).get('/socket.io/?EIO=4&transport=polling');
    expect(res.status).toBe(200);
    expect(res.body.path).toBe('/socket.io/?EIO=4&transport=polling');
  });

  it('exposes /health with the enabled routes', async () => {
    const res = await request(gateway).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.routes).toContain('/api/donors');
  });

  it('rejects requests without a token (A-02)', async () => {
    const res = await request(gateway).get('/api/donors/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects expired, foreign-issuer, wrong-client and garbage tokens', async () => {
    const bad = [
      await token({}, { exp: '-1m' }),
      await token({}, { iss: 'http://evil/realms/bloodlink' }),
      await token({ azp: 'other-client' }),
      'not.a.jwt'
    ];
    for (const t of bad) {
      expect((await request(gateway).get('/api/donors/me').set('authorization', `Bearer ${t}`)).status).toBe(
        401
      );
    }
  });

  it('forwards identity headers and rewrites the path', async () => {
    const t = await token({ email: 'donneur@bloodlink.ma', name: 'Youssef El Amrani' });
    const res = await request(gateway)
      .get('/api/donors/me?x=1')
      .set('authorization', `Bearer ${t}`)
      .set('x-correlation-id', 'corr-1');
    expect(res.status).toBe(200);
    expect(res.body.path).toBe('/donors/me?x=1');
    expect(res.body.headers['x-user-id']).toBe('user-123');
    expect(res.body.headers['x-user-roles']).toBe('DONOR');
    expect(res.body.headers['x-user-email']).toBe('donneur@bloodlink.ma');
    expect(decodeURIComponent(res.body.headers['x-user-name'])).toBe('Youssef El Amrani');
    expect(res.body.headers['x-correlation-id']).toBe('corr-1');
  });

  it('never lets clients spoof identity headers', async () => {
    const t = await token();
    const res = await request(gateway)
      .get('/api/donors/me')
      .set('authorization', `Bearer ${t}`)
      .set('x-user-roles', 'ADMIN')
      .set('x-user-id', 'someone-else');
    expect(res.body.headers['x-user-id']).toBe('user-123');
    expect(res.body.headers['x-user-roles']).toBe('DONOR');
  });

  it('allows public paths without a token and strips spoofed headers there too', async () => {
    const res = await request(gateway).get('/api/requests/public/abc').set('x-user-id', 'spoof');
    expect(res.status).toBe(200);
    expect(res.body.path).toBe('/requests/public/abc');
    expect(res.body.headers['x-user-id']).toBeUndefined();
    expect((await request(gateway).get('/api/requests/123')).status).toBe(401);
  });

  it('returns 502 when a service is down', async () => {
    const t = await token();
    const res = await request(gateway).get('/api/down/x').set('authorization', `Bearer ${t}`);
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('BAD_GATEWAY');
  });

  it('returns 404 for unknown routes', async () => {
    const t = await token();
    expect((await request(gateway).get('/api/unknown').set('authorization', `Bearer ${t}`)).status).toBe(404);
  });
});

describe('loadConfig', () => {
  it('enables only routes whose service URL is set', () => {
    const cfg = loadConfig({ DONOR_SERVICE_URL: 'http://donor:3000', CORS_ORIGINS: 'a, b' });
    expect(cfg.routes.map((r) => r.prefix)).toEqual(['/api/donors']);
    expect(cfg.corsOrigins).toEqual(['a', 'b']);
    expect(cfg.socketTarget).toBeNull();
    expect(loadConfig({ NOTIFICATION_SERVICE_URL: 'http://notif:3000' }).socketTarget).toBe(
      'http://notif:3000'
    );
  });
});

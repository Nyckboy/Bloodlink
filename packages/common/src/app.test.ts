import express from 'express';
import request from 'supertest';
import { createServiceApp } from './app';
import { createLogger } from './logger';
import { HttpError, asyncHandler } from './errors';
import { requireAuth, requireRole } from './middleware';
import { z } from 'zod';

function buildApp(readyOk = true) {
  const routes = express.Router();
  routes.get('/me', requireAuth, (req, res) => {
    res.json(req.user);
  });
  routes.get('/admin', requireRole('ADMIN'), (_req, res) => {
    res.json({ ok: true });
  });
  routes.get(
    '/boom',
    asyncHandler(async () => {
      throw HttpError.conflict('already exists');
    })
  );
  routes.post('/validate', (req, _res, next) => {
    try {
      z.object({ n: z.number() }).parse(req.body);
    } catch (e) {
      return next(e);
    }
    next(new Error('unreachable'));
  });
  const logger = createLogger('test');
  logger.level = 'silent';
  return createServiceApp({ service: 'test', logger, routes, readiness: { db: () => readyOk } });
}

describe('createServiceApp', () => {
  it('serves /health and generates a correlation id', async () => {
    const res = await request(buildApp()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'UP', service: 'test' });
    expect(res.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('propagates an incoming correlation id', async () => {
    const res = await request(buildApp()).get('/health').set('x-correlation-id', 'abc-123');
    expect(res.headers['x-correlation-id']).toBe('abc-123');
  });

  it('reports readiness of dependencies', async () => {
    expect((await request(buildApp(true)).get('/health/ready')).status).toBe(200);
    const down = await request(buildApp(false)).get('/health/ready');
    expect(down.status).toBe(503);
    expect(down.body.checks).toEqual({ db: 'DOWN' });
  });

  it('builds req.user from gateway headers and filters unknown roles', async () => {
    const res = await request(buildApp())
      .get('/me')
      .set('x-user-id', 'u1')
      .set('x-user-roles', 'DONOR,HACKER')
      .set('x-user-email', 'a@b.ma')
      .set('x-user-name', encodeURIComponent('Salma Benali'));
    expect(res.body).toEqual({ id: 'u1', roles: ['DONOR'], email: 'a@b.ma', name: 'Salma Benali' });
  });

  it('rejects anonymous and wrong-role requests', async () => {
    expect((await request(buildApp()).get('/me')).status).toBe(401);
    const res = await request(buildApp()).get('/admin').set('x-user-id', 'u1').set('x-user-roles', 'DONOR');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('formats HttpError, validation errors and 404s', async () => {
    const app = buildApp();
    expect((await request(app).get('/boom')).body.error).toMatchObject({
      code: 'CONFLICT',
      message: 'already exists'
    });
    expect((await request(app).post('/validate').send({ n: 'x' })).body.error.code).toBe('VALIDATION_ERROR');
    expect((await request(app).get('/nope')).status).toBe(404);
  });

  it('exposes Prometheus metrics', async () => {
    const res = await request(buildApp()).get('/metrics');
    expect(res.status).toBe(200);
    expect(res.text).toContain('http_request_duration_seconds');
  });
});

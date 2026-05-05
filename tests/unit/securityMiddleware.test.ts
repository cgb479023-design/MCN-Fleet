import { describe, expect, it, beforeEach } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import { createAuthMiddleware, createCorsMiddleware, createRateLimitMiddleware, loadSecurityConfig } from '../../server/middleware/security';

describe('security middleware', () => {
  beforeEach(() => {
    delete process.env.MCN_AUTH_TOKEN;
    delete process.env.CORS_ALLOWED_ORIGINS;
    delete process.env.ENABLE_RATE_LIMIT;
    delete process.env.RATE_LIMIT_MAX;
    delete process.env.RATE_LIMIT_WINDOW_MS;
    delete process.env.NODE_ENV;
  });

  it('allows requests when auth token is not configured', async () => {
    const app = express();
    const config = loadSecurityConfig();
    app.use(createAuthMiddleware(config));
    app.get('/api/test', (_req, res) => res.json({ ok: true }));

    await supertest(app).get('/api/test').expect(200);
  });

  it('rejects unauthorized API requests when auth token is configured', async () => {
    process.env.MCN_AUTH_TOKEN = 'secret';
    const app = express();
    const config = loadSecurityConfig();
    app.use(createAuthMiddleware(config));
    app.get('/api/test', (_req, res) => res.json({ ok: true }));

    await supertest(app).get('/api/test').expect(401);
    await supertest(app).get('/api/test').set('Authorization', 'Bearer secret').expect(200);
  });

  it('always allows /api/health without token', async () => {
    process.env.MCN_AUTH_TOKEN = 'secret';
    const app = express();
    const config = loadSecurityConfig();
    app.use(createAuthMiddleware(config));
    app.get('/api/health', (_req, res) => res.json({ ok: true }));

    await supertest(app).get('/api/health').expect(200);
  });

  it('rate-limits API requests in production', async () => {
    process.env.NODE_ENV = 'production';
    process.env.MCN_AUTH_TOKEN = '';
    process.env.RATE_LIMIT_MAX = '2';
    process.env.RATE_LIMIT_WINDOW_MS = '60000';
    const app = express();
    const config = loadSecurityConfig();
    app.use(createRateLimitMiddleware(config));
    app.get('/api/test', (_req, res) => res.json({ ok: true }));

    await supertest(app).get('/api/test').expect(200);
    await supertest(app).get('/api/test').expect(200);
    await supertest(app).get('/api/test').expect(429);
  });

  it('applies CORS headers for allowed origins', async () => {
    process.env.CORS_ALLOWED_ORIGINS = 'http://example.com';
    const app = express();
    const config = loadSecurityConfig();
    app.use(createCorsMiddleware(config));
    app.get('/api/test', (_req, res) => res.json({ ok: true }));

    await supertest(app)
      .options('/api/test')
      .set('Origin', 'http://example.com')
      .expect(204)
      .expect('Access-Control-Allow-Origin', 'http://example.com');
  });
});


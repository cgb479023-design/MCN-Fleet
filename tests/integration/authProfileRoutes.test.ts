import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import supertest from 'supertest';

describe('Auth profile routes', () => {
  const originalCwd = process.cwd();
  let tempRoot = '';

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mcn-auth-profile-routes-'));
    process.chdir(tempRoot);

    fs.mkdirSync(path.join(tempRoot, '.playwright-userData', 'askstudio'), { recursive: true });
    fs.mkdirSync(path.join(tempRoot, '.playwright-fleet', 'profile_KAREN_AI'), { recursive: true });
    fs.mkdirSync(path.join(tempRoot, '.runtime', 'strict-real-preflight'), { recursive: true });

    const report = {
      generatedAt: '2026-06-16T10:02:44.460Z',
      results: [
        { name: 'AskStudio', status: 'AUTHORIZED', checkedAt: '2026-06-16T10:02:10.000Z' },
        { name: 'KAREN_AI', status: 'AUTHORIZED', checkedAt: '2026-06-16T10:02:20.000Z' },
      ],
    };

    fs.writeFileSync(
      path.join(tempRoot, '.runtime', 'strict-real-preflight', 'strict_real_auth_test.json'),
      JSON.stringify(report, null, 2),
      'utf8'
    );
  });

  afterEach(() => {
    process.chdir(originalCwd);
    vi.resetModules();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('treats KAREN_AI auth proof as active for the karen API profile', async () => {
    const { registerAuthProfileRoutes } = await import('../../server/routes/authProfileRoutes');

    const app = express();
    registerAuthProfileRoutes(app);

    const response = await supertest(app).get('/api/auth/profiles').expect(200);

    expect(response.body.status).toBe('success');
    expect(response.body.data.allAuthorized).toBe(true);

    const askstudio = response.body.data.profiles.find((profile: any) => profile.name === 'askstudio');
    const karen = response.body.data.profiles.find((profile: any) => profile.name === 'karen');

    expect(askstudio?.profileActive).toBe(true);
    expect(karen?.profileActive).toBe(true);
  });
});

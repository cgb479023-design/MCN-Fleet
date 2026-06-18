import { test, expect } from '@playwright/test';

/**
 * Strict-Real Preflight Checks
 *
 * Runs API-only verification before any strict-real E2E test begins.
 * Validates: env seal, dual-profile authorization, health endpoint.
 * No browser interaction needed.
 */

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3001';

test.describe('Strict-Real Preflight', () => {
  test('health endpoint is reachable', async ({ request }) => {
    const response = await request.get(`${BASE_URL}/api/health`);
    expect(response.ok()).toBeTruthy();
    const body = await response.json();
    expect(body.status).toBe('ok');
  });

  test('fleet status endpoint returns data', async ({ request }) => {
    const response = await request.get(`${BASE_URL}/api/fleet/status`);
    expect(response.ok()).toBeTruthy();
    const body = await response.json();
    expect(body.status).toBe('success');
  });

  test('AskStudio profile is registered', async ({ request }) => {
    const response = await request.get(`${BASE_URL}/api/auth/profile/askstudio`);
    expect(response.ok()).toBeTruthy();
    const body = await response.json();
    expect(body.status).toBe('success');
    expect(body.data).toBeDefined();
    expect(body.data.role).toBe('generation');
    expect(body.data.capabilities).toBeDefined();
    expect(body.data.capabilities.length).toBeGreaterThan(0);
  });

  test('KAREN_AI profile is registered', async ({ request }) => {
    const response = await request.get(`${BASE_URL}/api/auth/profile/karen`);
    expect(response.ok()).toBeTruthy();
    const body = await response.json();
    expect(body.status).toBe('success');
    expect(body.data).toBeDefined();
    expect(body.data.role).toBe('upload');
    expect(body.data.capabilities).toBeDefined();
    expect(body.data.capabilities.length).toBeGreaterThan(0);
  });

  test('both profiles are authorized (strict-real gate)', async ({ request }) => {
    const response = await request.get(`${BASE_URL}/api/auth/profiles`);
    expect(response.ok()).toBeTruthy();
    const body = await response.json();
    expect(body.status).toBe('success');
    expect(body.data.profiles).toBeDefined();
    expect(body.data.profiles.length).toBeGreaterThanOrEqual(2);

    for (const profile of body.data.profiles) {
      expect(
        profile.profileActive,
        `Profile ${profile.name} is not active. Run verify_strict_real_auth.ts to authorize.`
      ).toBe(true);
    }

    expect(body.data.allAuthorized).toBe(true);
  });

  test('E2E verification endpoint is accessible', async ({ request }) => {
    const response = await request.get(`${BASE_URL}/api/e2e/verify-closed-loop`);
    expect(response.ok(), 'E2E verification endpoint should be reachable').toBeTruthy();
    const body = await response.json();
    expect(body.status).toBe('success');
    expect(body.data).toBeDefined();
    expect(typeof body.data.overallStatus).toBe('string');
    expect(typeof body.data.totalPlans).toBe('number');
  });

  test('strict-real env seal: all fallback flags disabled', async ({ request }) => {
    const response = await request.get(`${BASE_URL}/api/fleet/config`);
    expect(response.ok(), 'Fleet config endpoint should be reachable').toBeTruthy();
    const body = await response.json();
    expect(body.status).toBe('success');
    const config = body.data;
    // In strict-real mode, all fallback flags must be false
    expect(config.E2E_ALLOW_SYNTHETIC_VIDEO, 'E2E_ALLOW_SYNTHETIC_VIDEO must be false').toBe(false);
    expect(config.E2E_ALLOW_GHOST_UPLOAD, 'E2E_ALLOW_GHOST_UPLOAD must be false').toBe(false);
    expect(config.E2E_FORCE_PLAN_FALLBACK, 'E2E_FORCE_PLAN_FALLBACK must be false').toBe(false);
    expect(config.E2E_ALLOW_DB_STATUS_FALLBACK, 'E2E_ALLOW_DB_STATUS_FALLBACK must be false').toBe(false);
    expect(config.E2E_SKIP_YT_VERIFY, 'E2E_SKIP_YT_VERIFY must be false').toBe(false);
  });
});

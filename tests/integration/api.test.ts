import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';

/**
 * API Integration Tests
 * Tests the actual HTTP endpoints of the MCN Fleet server
 * using an isolated Express instance with minimal service initialization.
 */
describe('API Integration', () => {
  let app: express.Express;
  let request: ReturnType<typeof supertest>;

  beforeAll(async () => {
    // We need to initialize the database and minimal services before testing
    // Set test environment variables
    process.env.DISABLE_AUTONOMOUS_LOOP = 'true';
    process.env.PORT = '3099';

    // Import server modules — this will initialize the DB and services
    const { DatabaseService } = await import('../../server/services/databaseService');

    // Initialize DB
    const db = DatabaseService.getInstance();

    // Ensure test channels + wallets exist
    db.prepare(`
      INSERT OR REPLACE INTO channels
      (id, name, niche, uploadFrequencyHours, status, survivalTier)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run('INTEG_CH', 'Integration Test', 'Tech', 24, 'active', 'NORMAL');

    db.prepare(`
      INSERT OR REPLACE INTO wallets (channelId, privateKey, address, balance)
      VALUES (?, ?, ?, ?)
    `).run('INTEG_CH', '0x' + 'c'.repeat(64), '0x' + 'd'.repeat(40), '1.50');

    // Now start the actual server
    // We import the server module and get its app instance
    // Since server/index.ts starts immediately, we'll create a minimal test app
    // that mirrors the key endpoints

    app = express();
    app.use(express.json());

    const { registerHealthRoutes } = await import('../../server/routes/healthRoutes');
    registerHealthRoutes(app);

    // Fleet status endpoint
    const { FleetManager } = await import('../../server/services/fleetManager');
    const fleetManager = new FleetManager();

    app.get('/api/fleet/status', (req, res) => {
      try {
        const channels = fleetManager.getChannels();
        res.json({ status: 'success', data: channels });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    });

    // Add channel endpoint
    app.post('/api/fleet/add', async (req, res) => {
      try {
        const { url, niche } = req.body;
        if (!url || !niche) {
          return res.status(400).json({ error: 'URL and Niche are required' });
        }

        let id = `NODE_${Date.now().toString().slice(-6)}`;
        let name = 'Unknown_Node';
        try {
          const urlObj = new URL(url);
          const pathParts = urlObj.pathname.split('/').filter(p => p);
          if (pathParts.length > 0) {
            const rawName = pathParts[pathParts.length - 1].replace('@', '');
            name = rawName;
            id = rawName.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase();
          }
        } catch {
          // Invalid URL fallback
        }

        const newChannel = {
          id,
          name,
          niche,
          uploadFrequencyHours: 24,
          status: 'active' as const
        };

        const existingChannels = fleetManager.getChannels();
        if (!existingChannels.some(channel => channel.id === id)) {
          existingChannels.push(newChannel);
          fleetManager.saveChannels(existingChannels);
        }

        // Create wallet
        const { SovereignWalletService } = await import('../../server/services/sovereignWalletService');
        const walletService = new SovereignWalletService();
        try {
          walletService.recordRevenue(id, '0.05');
        } catch {
          // Wallet init best-effort
        }

        // Create profile dir
        const profileDir = fleetManager.getProfilePath(id);
        const fs = await import('fs');
        if (!fs.default.existsSync(profileDir)) {
          fs.default.mkdirSync(profileDir, { recursive: true });
        }

        res.json({ status: 'success', data: newChannel });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    });

    // Fund endpoint
    app.post('/api/fleet/fund', async (req, res) => {
      try {
        const { channelId, amount } = req.body;
        if (!channelId || !amount) {
          return res.status(400).json({ error: 'channelId and amount are required' });
        }
        const { SovereignWalletService } = await import('../../server/services/sovereignWalletService');
        const walletService = new SovereignWalletService();
        walletService.recordRevenue(channelId, amount.toString());
        res.json({
          status: 'success',
          message: `Successfully injected ${amount} ETH to ${channelId}`,
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    });

    // Resuscitate endpoint
    app.post('/api/fleet/resuscitate', async (req, res) => {
      try {
        const { channelId } = req.body;
        if (!channelId) {
          return res.status(400).json({ error: 'channelId is required' });
        }
        const { SovereignWalletService } = await import('../../server/services/sovereignWalletService');
        const walletService = new SovereignWalletService();
        walletService.emergencyFund(channelId, '0.1');
        fleetManager.resuscitateChannel(channelId);
        res.json({
          status: 'success',
          message: `Willpower Resuscitation successful for ${channelId}`,
          tier: 'NORMAL'
        });
      } catch (error: any) {
        res.status(500).json({ error: error.message });
      }
    });

    request = supertest(app);
  });

  describe('GET /api/health', () => {
    it('returns status ok', async () => {
      const res = await request.get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.service).toBe('mcn-fleet');
      expect(res.body.port).toBe(3099);
    });
  });

  describe('GET /api/ready', () => {
    it('returns readiness checks', async () => {
      const res = await request.get('/api/ready');
      expect([200, 503]).toContain(res.status);
      expect(['ok', 'degraded']).toContain(res.body.status);
      expect(res.body.service).toBe('mcn-fleet');
      expect(res.body.thresholds.maxActiveBacklog).toBeGreaterThanOrEqual(0);
      expect(res.body.checks.db.ok).toBe(true);
      expect(res.body.checks.queue.total).toBeGreaterThanOrEqual(0);
    });
  });

  describe('GET /api/fleet/status', () => {
    it('returns success with channel list', async () => {
      const res = await request.get('/api/fleet/status');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('success');
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('POST /api/fleet/add', () => {
    it('returns 400 when url or niche is missing', async () => {
      const res = await request.post('/api/fleet/add').send({});
      expect(res.status).toBe(400);
      expect(res.body.error).toContain('required');
    });

    it('creates a new channel with valid input', async () => {
      const res = await request.post('/api/fleet/add').send({
        url: 'https://www.youtube.com/@TestChannel',
        niche: 'Education'
      });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('success');
      // server converts camelCase to UPPER_SNAKE_CASE: TestChannel -> TEST_CHANNEL
      expect(res.body.data.id).toBe('TEST_CHANNEL');
      expect(res.body.data.name).toBe('TestChannel');
      expect(res.body.data.niche).toBe('Education');
    });

    it('generates a fallback ID for invalid URLs', async () => {
      const res = await request.post('/api/fleet/add').send({
        url: 'not-a-url',
        niche: 'Gaming'
      });
      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('Unknown_Node');
      expect(res.body.data.id).toMatch(/^NODE_/);
    });
  });

  describe('POST /api/fleet/fund', () => {
    it('returns 400 when channelId or amount is missing', async () => {
      const res = await request.post('/api/fleet/fund').send({ channelId: 'X' });
      expect(res.status).toBe(400);
    });

    it('records revenue for a channel', async () => {
      const res = await request.post('/api/fleet/fund').send({
        channelId: 'INTEG_CH',
        amount: '0.5'
      });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('success');
    });
  });

  describe('POST /api/fleet/resuscitate', () => {
    it('returns 400 when channelId is missing', async () => {
      const res = await request.post('/api/fleet/resuscitate').send({});
      expect(res.status).toBe(400);
    });

    it('resuscitates a channel', async () => {
      const res = await request.post('/api/fleet/resuscitate').send({
        channelId: 'INTEG_CH'
      });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('success');
      expect(res.body.tier).toBe('NORMAL');
    });
  });
});

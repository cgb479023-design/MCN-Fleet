import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { FleetManager } from '../../server/services/fleetManager';
import { DatabaseService } from '../../server/services/databaseService';

/**
 * FleetManager unit tests
 * Tests channel CRUD, status transitions, resuscitation, and profile path generation.
 */
describe('FleetManager', () => {
  const testDbPath = path.join(process.cwd(), '.runtime', 'test_fleet.db');
  const testFleetDir = path.join(process.cwd(), '.runtime', 'test-fleet-dir');

  beforeAll(() => {
    const dir = path.dirname(testDbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
    if (fs.existsSync(testFleetDir)) fs.rmSync(testFleetDir, { recursive: true, force: true });
  });

  afterAll(() => {
    // Close DB connection to release file lock
    try {
      const db = (DatabaseService as any).instance;
      if (db && typeof db.close === 'function') {
         
        try { db.close(); } catch { /* best-effort cleanup */ }
      }
       
    } catch { /* best-effort cleanup */ }
    try { (DatabaseService as any).instance = undefined;   } catch { /* best-effort cleanup */ }
    // Skip deletion: Windows file lock. .runtime/ is gitignored so stale files are harmless.
  });

  beforeEach(() => {
    // Ensure test directory exists
    const dir = path.dirname(testDbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(testFleetDir)) fs.mkdirSync(testFleetDir, { recursive: true });

    const db = new Database(testDbPath);
    db.pragma('journal_mode = WAL');
    db.exec(`
      CREATE TABLE IF NOT EXISTS channels (
        id TEXT PRIMARY KEY,
        name TEXT,
        niche TEXT,
        uploadFrequencyHours INTEGER,
        lastUploadTime INTEGER,
        status TEXT,
        survivalTier TEXT,
        parentId TEXT,
        birthTime INTEGER,
        geneticSoul TEXT,
        lifecycleState TEXT
      );
      CREATE TABLE IF NOT EXISTS wallets (
        channelId TEXT PRIMARY KEY,
        privateKey TEXT,
        address TEXT,
        balance TEXT
      );
    `);
    (DatabaseService as any).instance = db;

    // Override fleetDir to test directory
    // We need to insert a test channel with sufficient balance for NORMAL tier
    db.prepare(`
      INSERT OR REPLACE INTO channels
      (id, name, niche, uploadFrequencyHours, status, survivalTier)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run('TEST_CH1', 'Test Channel 1', 'Tech', 24, 'active', 'NORMAL');

    db.prepare(`
      INSERT OR REPLACE INTO wallets (channelId, privateKey, address, balance)
      VALUES (?, ?, ?, ?)
    `).run('TEST_CH1', '0x' + 'a'.repeat(64), '0x' + 'b'.repeat(40), '1.50');
  });

  describe('getChannels', () => {
    it('returns all channels from the database', () => {
      const fm = new FleetManager();
      const channels = fm.getChannels();
      expect(channels.length).toBeGreaterThanOrEqual(1);
      const ch = channels.find(c => c.id === 'TEST_CH1');
      expect(ch).toBeDefined();
      expect(ch?.name).toBe('Test Channel 1');
    });

    it('returns empty array when no channels exist', () => {
      const db = DatabaseService.getInstance();
      db.prepare('DELETE FROM channels').run();
      const fm = new FleetManager();
      const channels = fm.getChannels();
      expect(channels).toEqual([]);
    });
  });

  describe('saveChannels', () => {
    it('saves a list of channels to the database', () => {
      const fm = new FleetManager();
      const channels = [
        {
          id: 'SAVE_CH',
          name: 'Saved Channel',
          niche: 'Gaming',
          uploadFrequencyHours: 12,
          status: 'active' as const,
          survivalTier: 'NORMAL',
        },
      ];
      fm.saveChannels(channels);

      const result = fm.getChannels();
      const saved = result.find(c => c.id === 'SAVE_CH');
      expect(saved).toBeDefined();
      expect(saved?.niche).toBe('Gaming');
    });
  });

  describe('getProfilePath', () => {
    it('returns the correct profile directory path', () => {
      const fm = new FleetManager();
      const profilePath = fm.getProfilePath('MY_CHANNEL');
      expect(profilePath).toContain('profile_MY_CHANNEL');
    });
  });

  describe('resuscitateChannel', () => {
    it('restores a DEAD channel to NORMAL/active', () => {
      const db = DatabaseService.getInstance();
      // Set channel to DEAD
      db.prepare("UPDATE channels SET status = 'dead', survivalTier = 'DEAD' WHERE id = ?").run('TEST_CH1');

      const fm = new FleetManager();
      fm.resuscitateChannel('TEST_CH1');

      const row = db.prepare('SELECT status, survivalTier FROM channels WHERE id = ?').get('TEST_CH1') as any;
      expect(row.status).toBe('active');
      expect(row.survivalTier).toBe('NORMAL');
    });
  });

  describe('updateChannelStatus', () => {
    it('updates channel status fields in the database', () => {
      const fm = new FleetManager();
      fm.updateChannelStatus('TEST_CH1', { status: 'paused' });

      const db = DatabaseService.getInstance();
      const row = db.prepare('SELECT status FROM channels WHERE id = ?').get('TEST_CH1') as any;
      expect(row.status).toBe('paused');
    });
  });

  describe('updateSoul', () => {
    it('sets channel to dead when decision is TERMINATE', async () => {
      const fm = new FleetManager();
      await fm.updateSoul('TEST_CH1', { timestamp: Date.now() }, 'TERMINATE');

      const db = DatabaseService.getInstance();
      const row = db.prepare('SELECT status FROM channels WHERE id = ?').get('TEST_CH1') as any;
      expect(row.status).toBe('dead');
    });

    it('updates lastUploadTime when timestamp is provided', async () => {
      const fm = new FleetManager();
      const ts = Date.now();
      await fm.updateSoul('TEST_CH1', { timestamp: ts }, 'PROCEED');

      const db = DatabaseService.getInstance();
      const row = db.prepare('SELECT lastUploadTime FROM channels WHERE id = ?').get('TEST_CH1') as any;
      expect(row.lastUploadTime).toBe(ts);
    });
  });
});

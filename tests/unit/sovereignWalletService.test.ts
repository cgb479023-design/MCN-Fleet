import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { SovereignWalletService } from '../../server/services/sovereignWalletService';
import { DatabaseService } from '../../server/services/databaseService';

/**
 * SovereignWalletService unit tests
 * Tests wallet creation, balance management, gas checking, and emergency fund logic.
 */
describe('SovereignWalletService', () => {
  const testDbPath = path.join(process.cwd(), '.runtime', 'test_wallet.db');

  beforeAll(() => {
    const dir = path.dirname(testDbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    // Create a clean test DB
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
  });

  afterAll(() => {
    // Close DB connection to release file lock
    try {
      const db = (DatabaseService as any).instance;
      if (db && typeof db.close === 'function') {
         
        try { db.close(); } catch { /* best-effort cleanup */ }
      }
       
    } catch { /* best-effort cleanup */ }
    // Reset singleton so next test suite gets a fresh instance
    try { (DatabaseService as any).instance = undefined;   } catch { /* best-effort cleanup */ }
    // Skip deletion: Windows file lock. .runtime/ is gitignored so stale files are harmless.
  });

  beforeEach(() => {
    // Reset singleton instance so each test uses fresh DB
    const db = new Database(testDbPath);
    db.pragma('journal_mode = WAL');
    db.exec(`
      CREATE TABLE IF NOT EXISTS wallets (
        channelId TEXT PRIMARY KEY,
        privateKey TEXT,
        address TEXT,
        balance TEXT
      );
      CREATE TABLE IF NOT EXISTS channels (
        id TEXT PRIMARY KEY,
        name TEXT,
        niche TEXT,
        uploadFrequencyHours INTEGER,
        status TEXT,
        survivalTier TEXT,
        parentId TEXT,
        birthTime INTEGER,
        geneticSoul TEXT,
        lifecycleState TEXT
      );
    `);
    // Inject test wallet into singleton
    (DatabaseService as any).instance = db;
  });

  describe('ensureWalletExists', () => {
    it('creates a new wallet for an unknown channel', () => {
      const svc = new SovereignWalletService();
      const wallet = svc.ensureWalletExists('TEST_CHANNEL');

      expect(wallet.channelId).toBe('TEST_CHANNEL');
      expect(wallet.address).toMatch(/^0x[a-fA-F0-9]{40}$/);
      expect(wallet.privateKey).toMatch(/^0x[a-fA-F0-9]{64}$/);
      expect(wallet.balance).toBe('0.05'); // Initial funding
    });

    it('returns existing wallet without creating a new one', () => {
      const svc = new SovereignWalletService();
      const wallet1 = svc.ensureWalletExists('EXISTING_CHANNEL');
      const wallet2 = svc.ensureWalletExists('EXISTING_CHANNEL');

      expect(wallet1.address).toBe(wallet2.address);
      expect(wallet1.privateKey).toBe(wallet2.privateKey);
    });
  });

  describe('checkGasForAction', () => {
    it('returns true when balance exceeds gas cost', async () => {
      const svc = new SovereignWalletService();
      svc.ensureWalletExists('GAS_OK_CHANNEL'); // Creates with 0.05 ETH
      const result = await svc.checkGasForAction('GAS_OK_CHANNEL');
      expect(result).toBe(true); // 0.05 > 0.001 ACTION_GAS_COST
    });

    it('allows ARBITRAGE debt when balance is low but non-negative', async () => {
      const svc = new SovereignWalletService();
      svc.ensureWalletExists('POOR_CHANNEL');
      // Manually set balance to near-zero
      const db = DatabaseService.getInstance();
      db.prepare("UPDATE wallets SET balance = '0.0001' WHERE channelId = ?").run('POOR_CHANNEL');
      // Service allows ARBITRAGE mode: returns true even for very low balance
      const result = await svc.checkGasForAction('POOR_CHANNEL');
      expect(result).toBe(true); // ARBITRAGE debt allowed
    });
  });

  describe('recordRevenue', () => {
    it('increases wallet balance by the revenue amount', () => {
      const svc = new SovereignWalletService();
      svc.ensureWalletExists('REVENUE_CHANNEL');

      const before = svc.ensureWalletExists('REVENUE_CHANNEL');
      svc.recordRevenue('REVENUE_CHANNEL', '0.10');
      const after = svc.ensureWalletExists('REVENUE_CHANNEL');

      expect(parseFloat(after.balance)).toBeCloseTo(parseFloat(before.balance) + 0.10, 4);
    });
  });

  describe('emergencyFund', () => {
    it('sets wallet balance to the emergency amount', () => {
      const svc = new SovereignWalletService();
      svc.ensureWalletExists('EMERGENCY_CHANNEL');

      // Drain the wallet
      const db = DatabaseService.getInstance();
      db.prepare("UPDATE wallets SET balance = '0.00001' WHERE channelId = ?").run('EMERGENCY_CHANNEL');

      svc.emergencyFund('EMERGENCY_CHANNEL', '0.1');
      const wallet = svc.ensureWalletExists('EMERGENCY_CHANNEL');

      expect(wallet.balance).toBe('0.1000'); // toFixed(4) in service
    });
  });
});

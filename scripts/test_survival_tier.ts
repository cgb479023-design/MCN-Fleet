/**
 * Survival Tier Full Chain E2E Test
 *
 * Verifies the complete survival tier lifecycle:
 * 1. Channel creation → NORMAL tier (balance > 1.0)
 * 2. Balance depletion → LOW_COMPUTE → CRITICAL → ARBITRAGE → DEAD
 * 3. Emergency fund injection → Recovery to NORMAL
 * 4. Wallet Gas deduction and ARBITRAGE debt mode
 * 5. Tier auto-update on getChannels()
 *
 * Run: npx tsx scripts/test_survival_tier.ts
 */
import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const TEST_DB = path.join(process.cwd(), '.runtime', 'test_survival_tier.db');
let PASS = 0;
let FAIL = 0;

function assert(condition: boolean, msg: string) {
  if (condition) {
    console.log(`  ✅ ${msg}`);
    PASS++;
  } else {
    console.log(`  ❌ ${msg}`);
    FAIL++;
  }
}

async function run() {
  console.log('\n═══════════════════════════════════════════════════');
  console.log('  SURVIVAL TIER FULL CHAIN E2E TEST');
  console.log('═══════════════════════════════════════════════════\n');

  // Setup test DB
  const testDir = path.dirname(TEST_DB);
  if (!fs.existsSync(testDir)) fs.mkdirSync(testDir, { recursive: true });
  if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);

  const db = new Database(TEST_DB);
  db.pragma('journal_mode = WAL');

  // Create schema
  db.exec(`
    CREATE TABLE channels (
      id TEXT PRIMARY KEY, name TEXT, niche TEXT, uploadFrequencyHours INTEGER,
      lastUploadTime INTEGER, status TEXT, survivalTier TEXT, parentId TEXT,
      birthTime INTEGER, geneticSoul TEXT, lifecycleState TEXT
    );
    CREATE TABLE wallets (channelId TEXT PRIMARY KEY, privateKey TEXT, address TEXT, balance TEXT);
    CREATE TABLE viral_genes (
      id TEXT PRIMARY KEY, sourceChannel TEXT, apv REAL, keywords TEXT,
      promptStructure TEXT, timestamp INTEGER
    );
    CREATE TABLE gene_fitness (
      geneId TEXT PRIMARY KEY, sourceChannel TEXT, status TEXT, failureReasons TEXT,
      selectionScore REAL, retentionScore REAL, lastApv REAL, lastRetentionRate REAL,
      lastTrendAlignment REAL, updatedAt INTEGER
    );
    CREATE TABLE retention_snapshots (
      id TEXT PRIMARY KEY, channelId TEXT, videoUrl TEXT, retentionRate REAL,
      avdPercent REAL, first3sHold REAL, completionRate REAL, engagementVelocity REAL,
      likeRate REAL, commentRate REAL, trendAlignment REAL, genomeSignature TEXT, createdAt INTEGER
    );
    CREATE TABLE manifests (
      id TEXT PRIMARY KEY, channelId TEXT, title TEXT, description TEXT,
      videoPrompt TEXT, pinnedComment TEXT, videoPath TEXT, status TEXT,
      scheduledDate TEXT, scheduledTime TEXT, commentStatus TEXT,
      pinnedCommentStatus TEXT, ghostCommentStatus TEXT, lastCommentError TEXT,
      lastUploadError TEXT, preferredPlatform TEXT, youtubeStatus TEXT,
      publishedAt INTEGER, workflowOwner TEXT, sourceGeneId TEXT,
      genomeSignature TEXT, learningStatus TEXT, timestamp INTEGER, updatedAt INTEGER
    );
    CREATE TABLE asset_usage (
      filename TEXT PRIMARY KEY, timestamp INTEGER, channelId TEXT
    );
  `);

  // Inject DatabaseService singleton
  const { DatabaseService } = await import('../server/services/databaseService');
  (DatabaseService as any).instance = db;

  // ─── STEP 1: Channel Creation & Tier Calculation ───
  console.log('\n── STEP 1: Channel Creation & Initial Tier ──');

  const { SovereignWalletService } = await import('../server/services/sovereignWalletService');
  const { FleetManager } = await import('../server/services/fleetManager');

  // Seed channel with high balance → should be NORMAL
  db.prepare("INSERT INTO channels (id, name, niche, uploadFrequencyHours, status, survivalTier) VALUES (?, ?, ?, ?, ?, ?)")
    .run('TIER_TEST', 'Tier Test Channel', 'Tech', 24, 'active', null);
  db.prepare("INSERT INTO wallets (channelId, privateKey, address, balance) VALUES (?, ?, ?, ?)")
    .run('TIER_TEST', '0x' + 'c'.repeat(64), '0x' + 'd'.repeat(40), '2.50');

  const fleetManager = new FleetManager();
  const walletService = new SovereignWalletService();

  // Get tier via public getSurvivalTier method
  const computedTier = await fleetManager.getSurvivalTier('TIER_TEST');
  assert(computedTier === 'NORMAL', `Balance 2.50 ETH → NORMAL tier (got: ${computedTier})`);

  // Check getChannels() auto-updates tier
  const channels = fleetManager.getChannels();
  const tierChannel = channels.find(c => c.id === 'TIER_TEST');
  assert(tierChannel !== undefined, 'Channel found in fleet');
  assert(tierChannel?.survivalTier === 'NORMAL', `getChannels() returns NORMAL tier`);

  // ─── STEP 2: Balance Depletion Chain ───
  console.log('\n── STEP 2: Balance Depletion → LOW_COMPUTE ──');

  // Reduce balance to 0.50 → LOW_COMPUTE
  db.prepare("UPDATE wallets SET balance = ? WHERE channelId = ?").run('0.50', 'TIER_TEST');
  const tierLow = await fleetManager.getSurvivalTier('TIER_TEST');
  assert(tierLow === 'LOW_COMPUTE', `Balance 0.50 ETH → LOW_COMPUTE (got: ${tierLow})`);

  // Reduce to 0.05 → CRITICAL
  db.prepare("UPDATE wallets SET balance = ? WHERE channelId = ?").run('0.05', 'TIER_TEST');
  const tierCritical = await fleetManager.getSurvivalTier('TIER_TEST');
  assert(tierCritical === 'CRITICAL', `Balance 0.05 ETH → CRITICAL (got: ${tierCritical})`);

  // Reduce to 0.00 → ARBITRAGE
  db.prepare("UPDATE wallets SET balance = ? WHERE channelId = ?").run('0.00', 'TIER_TEST');
  const tierArb = await fleetManager.getSurvivalTier('TIER_TEST');
  assert(tierArb === 'ARBITRAGE', `Balance 0.00 ETH → ARBITRAGE (got: ${tierArb})`);

  // Reduce to -0.01 → DEAD
  db.prepare("UPDATE wallets SET balance = ? WHERE channelId = ?").run('-0.01', 'TIER_TEST');
  const tierDead = await fleetManager.getSurvivalTier('TIER_TEST');
  assert(tierDead === 'DEAD', `Balance -0.01 ETH → DEAD (got: ${tierDead})`);

  // ─── STEP 3: Auto Status Update (DEAD detection) ───
  console.log('\n── STEP 3: Auto Status Update on getChannels() ──');

  // Reset to active but with DEAD-tier balance
  db.prepare("UPDATE channels SET status = ? WHERE id = ?").run('active', 'TIER_TEST');
  db.prepare("UPDATE wallets SET balance = ? WHERE channelId = ?").run('-0.05', 'TIER_TEST');

  // getChannels() should auto-detect DEAD and set status
  const channelsAfterDead = fleetManager.getChannels();
  const deadChannel = channelsAfterDead.find(c => c.id === 'TIER_TEST');
  assert(deadChannel?.status === 'dead', `getChannels() auto-sets status=dead when tier=DEAD`);
  assert(deadChannel?.survivalTier === 'DEAD', `getChannels() auto-sets tier=DEAD`);

  // ─── STEP 4: Resuscitation → NORMAL Recovery ───
  console.log('\n── STEP 4: Resuscitation → NORMAL Recovery ──');

  // Emergency fund
  walletService.emergencyFund('TIER_TEST', '0.10');
  const walletAfterFund = walletService.ensureWalletExists('TIER_TEST');
  assert(walletAfterFund.balance === '0.1000', `Emergency fund sets balance to 0.10 (got: ${walletAfterFund.balance})`);

  // Resuscitate channel
  fleetManager.resuscitateChannel('TIER_TEST');
  const channelsAfterRecovery = fleetManager.getChannels();
  const recoveredChannel = channelsAfterRecovery.find(c => c.id === 'TIER_TEST');
  assert(recoveredChannel?.status === 'active', `After resuscitation, status=active`);
  assert(recoveredChannel?.survivalTier === 'LOW_COMPUTE', `After resuscitation with 0.10 ETH, tier=LOW_COMPUTE (got: ${recoveredChannel?.survivalTier})`);

  // ─── STEP 5: Force Fund → NORMAL ───
  console.log('\n── STEP 5: Force Fund → NORMAL Recovery ──');

  walletService.recordRevenue('TIER_TEST', '2.00');
  const walletAfterFund2 = walletService.ensureWalletExists('TIER_TEST');
  const balance = parseFloat(walletAfterFund2.balance);
  assert(balance >= 1.0, `Balance after recordRevenue >= 1.0 (got: ${balance})`);

  const tierAfterFund = await fleetManager.getSurvivalTier('TIER_TEST');
  assert(tierAfterFund === 'NORMAL', `Balance >= 1.0 → NORMAL (got: ${tierAfterFund})`);

  // ─── STEP 6: Gas Deduction ───
  console.log('\n── STEP 6: Gas Deduction & ARBITRAGE Mode ──');

  // Create a new channel for gas testing
  db.prepare("INSERT INTO channels (id, name, niche, uploadFrequencyHours, status, survivalTier) VALUES (?, ?, ?, ?, ?, ?)")
    .run('GAS_TEST', 'Gas Test', 'Gaming', 24, 'active', null);
  db.prepare("INSERT INTO wallets (channelId, privateKey, address, balance) VALUES (?, ?, ?, ?)")
    .run('GAS_TEST', '0x' + 'e'.repeat(64), '0x' + 'f'.repeat(40), '0.05');

  // Should pass gas check (0.05 > 0.001 cost)
  const hasGas = await walletService.checkGasForAction('GAS_TEST');
  assert(hasGas === true, 'checkGasForAction returns true with 0.05 ETH balance');
  const walletAfterGas = walletService.ensureWalletExists('GAS_TEST');
  assert(parseFloat(walletAfterGas.balance) < 0.05, 'Balance decreased after gas deduction');

  // ARBITRAGE mode: low balance but >= 0
  db.prepare("UPDATE wallets SET balance = ? WHERE channelId = ?").run('0.0001', 'GAS_TEST');
  const gasPoor = await walletService.checkGasForAction('GAS_TEST');
  assert(gasPoor === true, 'checkGasForAction allows ARBITRAGE debt with balance >= 0');
  const walletPoor = walletService.ensureWalletExists('GAS_TEST');
  assert(parseFloat(walletPoor.balance) < 0, 'Balance goes negative in ARBITRAGE mode');

  // DEAD mode: negative balance, gas should fail
  db.prepare("UPDATE wallets SET balance = ? WHERE channelId = ?").run('-0.05', 'GAS_TEST');
  const gasDead = await walletService.checkGasForAction('GAS_TEST');
  assert(gasDead === false, 'checkGasForAction returns false with negative balance');

  // ─── STEP 7: SURVIVAL_CONFIG Tier Thresholds ───
  console.log('\n── STEP 7: SURVIVAL_CONFIG Threshold Validation ──');

  const { SURVIVAL_CONFIG } = await import('../server/survival/config');

  assert(SURVIVAL_CONFIG.TIERS.NORMAL.threshold === 1.0, 'NORMAL threshold is 1.0');
  assert(SURVIVAL_CONFIG.TIERS.LOW_COMPUTE.threshold === 0.1, 'LOW_COMPUTE threshold is 0.1');
  assert(SURVIVAL_CONFIG.TIERS.CRITICAL.threshold === 0.01, 'CRITICAL threshold is 0.01');
  assert(SURVIVAL_CONFIG.TIERS.ARBITRAGE.threshold === 0.0, 'ARBITRAGE threshold is 0.0');
  assert(SURVIVAL_CONFIG.TIERS.DEAD.threshold === -0.001, 'DEAD threshold is -0.001');

  // Verify model assignments
  assert(SURVIVAL_CONFIG.TIERS.NORMAL.model === 'claude-3-5-sonnet', 'NORMAL uses premium model');
  assert(SURVIVAL_CONFIG.TIERS.LOW_COMPUTE.model === 'gpt-4o-mini', 'LOW_COMPUTE uses cheaper model');
  assert(SURVIVAL_CONFIG.TIERS.CRITICAL.model === 'deepseek-chat', 'CRITICAL uses survival model');

  // ─── STEP 8: Full Lifecycle Loop ───
  console.log('\n── STEP 8: Full Lifecycle Loop ──');

  // Create fresh channel
  db.prepare("INSERT INTO channels (id, name, niche, uploadFrequencyHours, status, survivalTier) VALUES (?, ?, ?, ?, ?, ?)")
    .run('LIFECYCLE', 'Lifecycle Test', 'Science', 24, 'active', null);
  db.prepare("INSERT INTO wallets (channelId, privateKey, address, balance) VALUES (?, ?, ?, ?)")
    .run('LIFECYCLE', '0x' + '1'.repeat(64), '0x' + '2'.repeat(40), '5.00');

  // Phase 1: NORMAL (5.00 ETH)
  const phase1 = await fleetManager.getSurvivalTier('LIFECYCLE');
  assert(phase1 === 'NORMAL', `Phase 1: NORMAL at 5.00 ETH`);

  // Phase 2: Deplete to LOW_COMPUTE (0.50)
  db.prepare("UPDATE wallets SET balance = ? WHERE channelId = ?").run('0.50', 'LIFECYCLE');
  const phase2 = await fleetManager.getSurvivalTier('LIFECYCLE');
  assert(phase2 === 'LOW_COMPUTE', `Phase 2: LOW_COMPUTE at 0.50 ETH`);

  // Phase 3: 0.005 is between ARBITRAGE(0.0) and CRITICAL(0.01), so it's ARBITRAGE
  db.prepare("UPDATE wallets SET balance = ? WHERE channelId = ?").run('0.005', 'LIFECYCLE');
  const phase3 = await fleetManager.getSurvivalTier('LIFECYCLE');
  assert(phase3 === 'ARBITRAGE', `Phase 3: ARBITRAGE at 0.005 ETH (between 0.0 and 0.01) (got: ${phase3})`);

  // Phase 3b: 0.02 is CRITICAL (>= 0.01)
  db.prepare("UPDATE wallets SET balance = ? WHERE channelId = ?").run('0.02', 'LIFECYCLE');
  const phase3b = await fleetManager.getSurvivalTier('LIFECYCLE');
  assert(phase3b === 'CRITICAL', `Phase 3b: CRITICAL at 0.02 ETH (got: ${phase3b})`);

  // Phase 4: Deplete to DEAD (-0.01)
  db.prepare("UPDATE wallets SET balance = ? WHERE channelId = ?").run('-0.01', 'LIFECYCLE');
  const phase4 = await fleetManager.getSurvivalTier('LIFECYCLE');
  assert(phase4 === 'DEAD', `Phase 4: DEAD at -0.01 ETH`);

  // Phase 5: Recovery via emergency fund + resuscitation
  walletService.emergencyFund('LIFECYCLE', '1.50');
  fleetManager.resuscitateChannel('LIFECYCLE');
  const phase5 = await fleetManager.getSurvivalTier('LIFECYCLE');
  assert(phase5 === 'NORMAL', `Phase 5: Recovery to NORMAL at 1.50 ETH`);

  const channelsFinal = fleetManager.getChannels();
  const lifecycleChannel = channelsFinal.find(c => c.id === 'LIFECYCLE');
  assert(lifecycleChannel?.status === 'active', `Full loop: status restored to active`);

  // Cleanup
  db.close();
  if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
  const walPath = TEST_DB + '-wal';
  if (fs.existsSync(walPath)) fs.unlinkSync(walPath);

  // Summary
  console.log('\n═══════════════════════════════════════════════════');
  console.log(`  SURVIVAL TIER E2E: ${PASS} PASS, ${FAIL} FAIL`);
  console.log('═══════════════════════════════════════════════════\n');

  if (FAIL > 0) {
    console.log('⚠️  SURVIVAL TIER TEST FAILED\n');
    process.exit(1);
  } else {
    console.log('✅  SURVIVAL TIER TEST PASSED — all 8 steps verified\n');
  }
}

run().catch(e => {
  console.error('FATAL:', e.message);
  console.error(e.stack);
  process.exit(1);
});

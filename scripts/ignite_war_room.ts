import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const dbPath = path.join(process.cwd(), 'platform.db');
const db = new Database(dbPath);

console.log("🧬 [WAR ROOM] Initiating V7.0 Full-Chain Stress Test...");

// 1. Inject Survival Energy (2.0 ETH to trigger child node spawning)
console.log("💰 Injecting 2.0 ETH survival energy into KAREN_AI...");
db.prepare('INSERT OR REPLACE INTO wallets (channelId, balance) VALUES (?, ?)').run('KAREN_AI', '2.0000');

// 2. Reset Physical Cooldown & Align Lifecycle
console.log("⏱️ Resetting cooldowns and aligning lifecycle to THINK...");
db.prepare(`
    UPDATE channels 
    SET lastUploadTime = 0, 
        status = 'active', 
        lifecycleState = 'THINK',
        survivalTier = 'NORMAL'
    WHERE id = 'KAREN_AI'
`).run();

// 3. Clear Progress Baton to force a clean start
const progressPath = path.join(process.cwd(), '.claude', 'memory', 'progress.txt');
if (fs.existsSync(progressPath)) {
    fs.writeFileSync(progressPath, `[WAR_ROOM] Protocol Reset | Timestamp: ${new Date().toISOString()}\n`);
}

console.log("🚀 [READY] KAREN_AI is now primed for immediate V7.0 deployment.");
console.log("📈 Lineage Tree branch expected: KAREN_AI -> KAREN_AI_CHILD_01");
db.close();

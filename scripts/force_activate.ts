import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const dbPath = path.join(process.cwd(), 'platform.db');
const db = new Database(dbPath);

console.log("🧬 [FORCE_ACTIVATE] Hardening KAREN_AI state-machine...");

db.exec(`
    UPDATE channels 
    SET status = 'active', 
        lifecycleState = 'THINK', 
        survivalTier = 'NORMAL',
        lastUploadTime = 0
    WHERE id = 'KAREN_AI' OR id = 'NODE_001'; -- Fallback IDs
`);

// If no channels exist, create one
const count = db.prepare("SELECT COUNT(*) as count FROM channels").get().count;
if (count === 0) {
    db.prepare(`
        INSERT INTO channels (id, name, niche, uploadFrequencyHours, status, lifecycleState, survivalTier, lastUploadTime)
        VALUES ('KAREN_AI', 'Karen_AI_Primary', 'Cyberpunk Tech Reviews', 24, 'active', 'THINK', 'NORMAL', 0)
    `).run();
}

db.prepare('INSERT OR REPLACE INTO wallets (channelId, balance) VALUES (?, ?)').run('KAREN_AI', '5.0000');

console.log("✅ State-machine hardened.");
db.close();

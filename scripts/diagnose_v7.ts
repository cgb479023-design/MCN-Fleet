import Database from 'better-sqlite3';
import path from 'path';

const dbPath = path.join(process.cwd(), 'platform.db');
const db = new Database(dbPath);

console.log("--- V7.0 DIAGNOSTICS ---");
const channels = db.prepare("SELECT id, status, lifecycleState, balance FROM channels LEFT JOIN wallets ON channels.id = wallets.channelId").all();
console.log("CHANNELS:", JSON.stringify(channels, null, 2));

const logs = db.prepare("SELECT * FROM viral_genes LIMIT 5").all();
console.log("VIRAL_GENES (Lineage Seeds):", JSON.stringify(logs, null, 2));

db.close();

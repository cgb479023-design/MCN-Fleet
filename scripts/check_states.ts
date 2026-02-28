import Database from 'better-sqlite3';
import path from 'path';

const dbPath = path.join(process.cwd(), 'platform.db');
const db = new Database(dbPath);

console.log("--- State Audit ---");
const channel = db.prepare("SELECT * FROM channels WHERE id = 'KAREN_AI'").get();
console.log("Channel KAREN_AI:", JSON.stringify(channel, null, 2));

const wallet = db.prepare("SELECT * FROM wallets WHERE channelId = 'KAREN_AI'").get();
console.log("Wallet KAREN_AI:", JSON.stringify(wallet, null, 2));

const activeLoops = db.prepare("SELECT COUNT(*) as count FROM channels WHERE status = 'active'").get();
console.log("Active Nodes Count:", activeLoops.count);

db.close();

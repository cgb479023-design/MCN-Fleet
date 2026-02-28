import Database from 'better-sqlite3';
import path from 'path';

const dbPath = path.join(process.cwd(), 'platform.db');
const db = new Database(dbPath);

const channels = db.prepare('SELECT * FROM channels').all();
const manifests = db.prepare('SELECT * FROM manifests').all();

console.log('--- CHANNELS ---');
console.log(JSON.stringify(channels, null, 2));
console.log('--- MANIFESTS ---');
console.log(JSON.stringify(manifests, null, 2));

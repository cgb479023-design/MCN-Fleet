import Database from 'better-sqlite3';
const db = new Database('G:/MCN Fleet/platform.db');
const rows = db.prepare('SELECT id, status, youtubeStatus, commentStatus FROM manifests ORDER BY timestamp DESC LIMIT 5').all();
console.log(JSON.stringify(rows, null, 2));
db.close();

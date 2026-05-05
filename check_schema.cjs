const db = require('better-sqlite3')('platform.db');
const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='manifests'").get();
console.log(row ? row.sql : 'Table not found');

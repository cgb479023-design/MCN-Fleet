const db = require('better-sqlite3')('platform.db');
const rows = db.prepare("SELECT id, status FROM manifests WHERE id LIKE 'TEST_PLAN%'").all();
console.log("Found rows:", rows);

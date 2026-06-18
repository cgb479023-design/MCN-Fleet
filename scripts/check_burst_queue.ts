import Database from 'better-sqlite3';
import path from 'path';

const db = new Database('platform.db');
const rows = db.prepare(`
    SELECT id, title, status, scheduledDate, scheduledTime, youtubeStatus
    FROM manifests
    WHERE scheduledDate >= date('now')
    ORDER BY scheduledDate ASC, scheduledTime ASC
    LIMIT 20
`).all();

console.log('--- CURRENT PUBLISH QUEUE ---');
rows.forEach(row => {
    console.log(`[${row.scheduledDate} ${row.scheduledTime}] ${row.status} | YT: ${row.youtubeStatus} | ${row.title}`);
});
console.log('---------------------------');
db.close();

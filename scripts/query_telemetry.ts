import Database from 'better-sqlite3';
import path from 'path';

const dbPath = path.join(process.cwd(), 'platform.db');
const db = new Database(dbPath);

console.log('📊 Connecting to MCN Fleet SQLite state machine database...');
console.log(`📁 File: ${dbPath}`);

const rows = db.prepare(`
  SELECT id, channelId, videoUrl, retentionRate, avdPercent, viewCount, likeCount, commentCount, telemetrySource, rewatchRatio, createdAt
  FROM retention_snapshots
  ORDER BY createdAt DESC
  LIMIT 8
`).all() as any[];

console.log('\n========================================================================');
console.log('📡 REAL-TIME YPP TELEMETRY RETENTION SNAPSHOTS (Latest 8 Records)');
console.log('========================================================================');

if (rows.length === 0) {
  console.log('ℹ️ No telemetry snapshots found in the database yet.');
} else {
  rows.forEach((row, index) => {
    console.log(`\n[Snapshot #${index + 1}] ID: ${row.id}`);
    console.log(`  📺 Video URL: ${row.videoUrl}`);
    console.log(`  🤖 Channel: ${row.channelId} | Source: ${row.telemetrySource}`);
    console.log(`  📈 Views: ${row.viewCount ?? 'n/a'} | Likes: ${row.likeCount ?? 'n/a'} | Comments: ${row.commentCount ?? 'n/a'}`);
    console.log(`  ⏱️ Retention Rate: ${(row.retentionRate * 100).toFixed(1)}% | AVD Percent: ${(row.avdPercent * 100).toFixed(1)}% | Rewatch Ratio: ${row.rewatchRatio ? row.rewatchRatio.toFixed(2) : 'n/a'}`);
    console.log(`  📅 Timestamp: ${new Date(row.createdAt).toLocaleString()}`);
  });
}
console.log('\n========================================================================');
db.close();

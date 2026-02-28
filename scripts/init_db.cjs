const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const dbPath = path.join(process.cwd(), 'platform.db');
const db = new Database(dbPath);

db.exec(`
  CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY,
    name TEXT,
    niche TEXT,
    uploadFrequencyHours INTEGER,
    lastUploadTime INTEGER,
    status TEXT,
    survivalTier TEXT,
    parentId TEXT,
    birthTime INTEGER,
    geneticSoul TEXT,
    lifecycleState TEXT
  );

  CREATE TABLE IF NOT EXISTS wallets (
    channelId TEXT PRIMARY KEY,
    privateKey TEXT,
    address TEXT,
    balance TEXT,
    FOREIGN KEY(channelId) REFERENCES channels(id)
  );

  CREATE TABLE IF NOT EXISTS viral_genes (
    id TEXT PRIMARY KEY,
    sourceChannel TEXT,
    apv REAL,
    keywords TEXT,
    promptStructure TEXT,
    timestamp INTEGER,
    FOREIGN KEY(sourceChannel) REFERENCES channels(id)
  );

  CREATE TABLE IF NOT EXISTS asset_usage (
    filename TEXT PRIMARY KEY,
    timestamp INTEGER,
    channelId TEXT,
    FOREIGN KEY(channelId) REFERENCES channels(id)
  );
`);

console.log('Database initialized successfully.');

// Simple Migration check
const channelsPath = path.join(process.cwd(), 'channels.json');
if (fs.existsSync(channelsPath)) {
    const channels = JSON.parse(fs.readFileSync(channelsPath, 'utf-8'));
    const insert = db.prepare('INSERT OR REPLACE INTO channels (id, name, niche, uploadFrequencyHours, status) VALUES (?, ?, ?, ?, ?)');
    const transaction = db.transaction((list) => {
        for (const c of list) {
            insert.run(c.id, c.name, c.niche, c.uploadFrequencyHours, c.status);
        }
    });
    transaction(channels);
    console.log('Channels migrated.');
}

db.close();

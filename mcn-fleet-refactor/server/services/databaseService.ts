import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { SysLogService } from './sysLogService';

export class DatabaseService {
  private static instance: Database.Database;
  private static readonly dbPath = path.join(process.cwd(), 'platform.db');

  public static getInstance(): Database.Database {
    if (!this.instance) {
      this.instance = new Database(this.dbPath);
      this.instance.pragma('journal_mode = WAL');
      this.initSchema();
    }
    return this.instance;
  }

  private static ensureColumn(db: Database.Database, table: string, column: string, ddl: string) {
    const tableInfo = db.prepare(`PRAGMA table_info(${table})`).all() as any[];
    const columns = new Set(tableInfo.map(c => c.name));
    if (!columns.has(column)) {
      SysLogService.info(`[Database] Adding missing column: ${column} to ${table}`);
      db.exec(ddl);
    }
  }

  private static initSchema() {
    SysLogService.info('[Database] Initializing state-machine schema...');
    const db = this.instance;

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

      CREATE TABLE IF NOT EXISTS manifests (
        id TEXT PRIMARY KEY,
        channelId TEXT,
        title TEXT,
        description TEXT,
        pinnedComment TEXT,
        videoPath TEXT,
        status TEXT,
        scheduledDate TEXT,
        scheduledTime TEXT,
        commentStatus TEXT,
        preferredPlatform TEXT,
        youtubeStatus TEXT,
        publishedAt INTEGER,
        workflowOwner TEXT,
        timestamp INTEGER,
        videoPrompt TEXT,
        localVideoPath TEXT,
        youtubeVideoId TEXT,
        youtubeUrl TEXT,
        scheduledAtUtc TEXT,
        processingStatus TEXT,
        ownerCommentStatus TEXT,
        lastError TEXT,
        lastCheckedAt INTEGER,
        retryCount INTEGER DEFAULT 0,
        leaseUntil INTEGER,
        FOREIGN KEY(channelId) REFERENCES channels(id)
      );
    `);

    this.ensureColumn(db, 'manifests', 'scheduledDate', 'ALTER TABLE manifests ADD COLUMN scheduledDate TEXT;');
    this.ensureColumn(db, 'manifests', 'scheduledTime', 'ALTER TABLE manifests ADD COLUMN scheduledTime TEXT;');
    this.ensureColumn(db, 'manifests', 'commentStatus', 'ALTER TABLE manifests ADD COLUMN commentStatus TEXT;');
    this.ensureColumn(db, 'manifests', 'preferredPlatform', 'ALTER TABLE manifests ADD COLUMN preferredPlatform TEXT;');
    this.ensureColumn(db, 'manifests', 'youtubeStatus', 'ALTER TABLE manifests ADD COLUMN youtubeStatus TEXT;');
    this.ensureColumn(db, 'manifests', 'publishedAt', 'ALTER TABLE manifests ADD COLUMN publishedAt INTEGER;');
    this.ensureColumn(db, 'manifests', 'workflowOwner', 'ALTER TABLE manifests ADD COLUMN workflowOwner TEXT;');
    this.ensureColumn(db, 'manifests', 'videoPrompt', 'ALTER TABLE manifests ADD COLUMN videoPrompt TEXT;');
    this.ensureColumn(db, 'manifests', 'localVideoPath', 'ALTER TABLE manifests ADD COLUMN localVideoPath TEXT;');
    this.ensureColumn(db, 'manifests', 'youtubeVideoId', 'ALTER TABLE manifests ADD COLUMN youtubeVideoId TEXT;');
    this.ensureColumn(db, 'manifests', 'youtubeUrl', 'ALTER TABLE manifests ADD COLUMN youtubeUrl TEXT;');
    this.ensureColumn(db, 'manifests', 'scheduledAtUtc', 'ALTER TABLE manifests ADD COLUMN scheduledAtUtc TEXT;');
    this.ensureColumn(db, 'manifests', 'processingStatus', 'ALTER TABLE manifests ADD COLUMN processingStatus TEXT;');
    this.ensureColumn(db, 'manifests', 'ownerCommentStatus', 'ALTER TABLE manifests ADD COLUMN ownerCommentStatus TEXT;');
    this.ensureColumn(db, 'manifests', 'lastError', 'ALTER TABLE manifests ADD COLUMN lastError TEXT;');
    this.ensureColumn(db, 'manifests', 'lastCheckedAt', 'ALTER TABLE manifests ADD COLUMN lastCheckedAt INTEGER;');
    this.ensureColumn(db, 'manifests', 'retryCount', 'ALTER TABLE manifests ADD COLUMN retryCount INTEGER DEFAULT 0;');
    this.ensureColumn(db, 'manifests', 'leaseUntil', 'ALTER TABLE manifests ADD COLUMN leaseUntil INTEGER;');

    SysLogService.info('[Database] Schema synchronized.');
  }

  public static async migrateFromJSON() {
    const db = this.getInstance();

    if (fs.existsSync(this.dbPath)) {
      const backupPath = path.join(process.cwd(), '.playwright-fleet', 'platform.db.backup');
      if (!fs.existsSync(path.dirname(backupPath))) {
        fs.mkdirSync(path.dirname(backupPath), { recursive: true });
      }
      fs.copyFileSync(this.dbPath, backupPath);
      SysLogService.info(`[Praetorian] Physical state-machine backup created at ${backupPath}`);
    }

    db.pragma('foreign_keys = OFF');

    try {
      const channelsPath = path.join(process.cwd(), 'channels.json');
      if (fs.existsSync(channelsPath)) {
        SysLogService.info('[Migration] Porting channels.json to SQLite...');
        const channels = JSON.parse(fs.readFileSync(channelsPath, 'utf-8'));
        const insert = db.prepare(`
          INSERT OR REPLACE INTO channels
          (id, name, niche, uploadFrequencyHours, lastUploadTime, status, survivalTier, parentId, birthTime, geneticSoul, lifecycleState)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const transaction = db.transaction((list: any[]) => {
          for (const c of list) {
            insert.run(c.id, c.name, c.niche, c.uploadFrequencyHours, c.lastUploadTime || null, c.status, c.survivalTier || null, c.parentId || null, c.birthTime || null, c.geneticSoul || null, c.lifecycleState || null);
          }
        });
        transaction(channels);
        fs.renameSync(channelsPath, channelsPath + '.bak');
      }

      const walletsPath = path.join(process.cwd(), 'sovereign_wallets.json');
      if (fs.existsSync(walletsPath)) {
        SysLogService.info('[Migration] Porting sovereign_wallets.json to SQLite...');
        const wallets = JSON.parse(fs.readFileSync(walletsPath, 'utf-8'));
        const insert = db.prepare('INSERT OR REPLACE INTO wallets (channelId, privateKey, address, balance) VALUES (?, ?, ?, ?)');
        const transaction = db.transaction((list: any[]) => {
          for (const w of list) insert.run(w.channelId, w.privateKey, w.address, w.balance);
        });
        transaction(wallets);
        fs.renameSync(walletsPath, walletsPath + '.bak');
      }

      const genesPath = path.join(process.cwd(), 'gene_bank.json');
      if (fs.existsSync(genesPath)) {
        SysLogService.info('[Migration] Porting gene_bank.json to SQLite...');
        const genes = JSON.parse(fs.readFileSync(genesPath, 'utf-8'));
        const insert = db.prepare('INSERT OR REPLACE INTO viral_genes (id, sourceChannel, apv, keywords, promptStructure, timestamp) VALUES (?, ?, ?, ?, ?, ?)');
        const transaction = db.transaction((list: any[]) => {
          for (const g of list) insert.run(g.id, g.sourceChannel, g.apv, JSON.stringify(g.keywords), g.promptStructure, g.timestamp);
        });
        transaction(genes);
        fs.renameSync(genesPath, genesPath + '.bak');
      }

      const assetsPath = path.join(process.cwd(), 'used_assets.json');
      if (fs.existsSync(assetsPath)) {
        SysLogService.info('[Migration] Porting used_assets.json to SQLite...');
        const assets = JSON.parse(fs.readFileSync(assetsPath, 'utf-8'));
        const insert = db.prepare('INSERT OR REPLACE INTO asset_usage (filename, timestamp, channelId) VALUES (?, ?, ?)');
        const transaction = db.transaction((obj: Record<string, any>) => {
          for (const [filename, data] of Object.entries(obj)) insert.run(filename, data.timestamp, data.channelId);
        });
        transaction(assets);
        fs.renameSync(assetsPath, assetsPath + '.bak');
      }

      SysLogService.info('[Migration] All metabolic data ported to platform.db. DNA updated.');
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }
}

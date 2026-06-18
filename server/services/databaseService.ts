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
        uploadProgress INTEGER DEFAULT 0,
        ownerCommentStatus TEXT,
        pinnedCommentStatus TEXT,
        ghostCommentStatus TEXT,
        lastError TEXT,
        lastUploadError TEXT,
        lastCommentError TEXT,
        lastCheckedAt INTEGER,
        retryCount INTEGER DEFAULT 0,
        sourceGeneId TEXT,
        genomeSignature TEXT,
        learningStatus TEXT,
        learningSampleStatus TEXT,
        learningConfidence REAL,
        learningSampleSize INTEGER,
        learningWindow TEXT,
        learningDueAt INTEGER,
        assetQualityStatus TEXT,
        assetQualityJson TEXT,
        assetHash TEXT,
        errorCategory TEXT,
        nextRetryAt INTEGER,
        growthComplianceStatus TEXT,
        growthComplianceNotes TEXT,
        experimentId TEXT,
        experimentArm TEXT,
        tags TEXT,
        playlists TEXT,
        alteredContent TEXT,
        metadataContractStatus TEXT,
        metadataRepairJson TEXT,
        metadataRepairedAt INTEGER,
        updatedAt INTEGER,
        leaseUntil INTEGER,
        provenance TEXT,
        authTimestamp INTEGER,
        FOREIGN KEY(channelId) REFERENCES channels(id)
      );

      CREATE TABLE IF NOT EXISTS evolution_runs (
        id TEXT PRIMARY KEY,
        channelId TEXT,
        layer TEXT,
        status TEXT,
        signalLevel TEXT,
        burstMode INTEGER DEFAULT 0,
        apv REAL,
        rewatchRatio REAL,
        viralPotential REAL,
        recommendedCadenceMinutes INTEGER,
        manifestId TEXT,
        summaryJson TEXT,
        lastError TEXT,
        createdAt INTEGER,
        updatedAt INTEGER
      );

      CREATE TABLE IF NOT EXISTS sense_snapshots (
        id TEXT PRIMARY KEY,
        runId TEXT,
        channelId TEXT,
        metricKey TEXT,
        prompt TEXT,
        rawResponse TEXT,
        normalizedJson TEXT,
        numericValue REAL,
        status TEXT,
        timestamp INTEGER
      );

      CREATE TABLE IF NOT EXISTS retention_snapshots (
        id TEXT PRIMARY KEY,
        channelId TEXT,
        videoUrl TEXT,
        retentionRate REAL,
        avdPercent REAL,
        first3sHold REAL,
        completionRate REAL,
        engagementVelocity REAL,
        likeRate REAL,
        commentRate REAL,
        trendAlignment REAL,
        genomeSignature TEXT,
        viewCount INTEGER,
        likeCount INTEGER,
        commentCount INTEGER,
        telemetrySource TEXT,
        firstHourVelocity REAL,
        shortsFeedShare REAL,
        rewatchRatio REAL,
        studioMetricConfidence REAL,
        rawTelemetryJson TEXT,
        createdAt INTEGER,
        FOREIGN KEY(channelId) REFERENCES channels(id)
      );

      CREATE TABLE IF NOT EXISTS gene_fitness (
        geneId TEXT PRIMARY KEY,
        sourceChannel TEXT,
        status TEXT,
        failureReasons TEXT,
        selectionScore REAL,
        retentionScore REAL,
        lastApv REAL,
        lastRetentionRate REAL,
        lastTrendAlignment REAL,
        sampleSize INTEGER DEFAULT 0,
        confidence REAL DEFAULT 0,
        firstSeenAt INTEGER,
        updatedAt INTEGER
      );

      CREATE TABLE IF NOT EXISTS universes (
        id TEXT PRIMARY KEY,
        name TEXT,
        description TEXT,
        loreRules TEXT,
        createdAt INTEGER,
        updatedAt INTEGER
      );

      CREATE TABLE IF NOT EXISTS characters (
        id TEXT PRIMARY KEY,
        universeId TEXT,
        name TEXT,
        description TEXT,
        traits TEXT,
        createdAt INTEGER,
        updatedAt INTEGER,
        FOREIGN KEY(universeId) REFERENCES universes(id)
      );

      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        universeId TEXT,
        name TEXT,
        description TEXT,
        timeline TEXT,
        status TEXT,
        traitsImpact TEXT,
        createdAt INTEGER,
        updatedAt INTEGER,
        FOREIGN KEY(universeId) REFERENCES universes(id)
      );

      CREATE TABLE IF NOT EXISTS timelines (
        id TEXT PRIMARY KEY,
        universeId TEXT,
        name TEXT,
        description TEXT,
        status TEXT,
        createdAt INTEGER,
        updatedAt INTEGER,
        FOREIGN KEY(universeId) REFERENCES universes(id)
      );

      CREATE TABLE IF NOT EXISTS dfl_predictions (
        id TEXT PRIMARY KEY,
        manifestId TEXT UNIQUE,
        theme TEXT,
        hookType TEXT,
        predictedViews INTEGER,
        predictedRetention REAL,
        predictedCtr REAL,
        timestamp INTEGER,
        FOREIGN KEY(manifestId) REFERENCES manifests(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS dfl_actuals (
        id TEXT PRIMARY KEY,
        manifestId TEXT UNIQUE,
        actualViews INTEGER,
        actualRetention REAL,
        actualCtr REAL,
        timestamp INTEGER,
        FOREIGN KEY(manifestId) REFERENCES manifests(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS dfl_comparisons (
        id TEXT PRIMARY KEY,
        manifestId TEXT UNIQUE,
        viewsDelta INTEGER,
        retentionDelta REAL,
        ctrDelta REAL,
        accuracyScore REAL,
        timestamp INTEGER,
        FOREIGN KEY(manifestId) REFERENCES manifests(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS dfl_weights (
        key TEXT PRIMARY KEY,
        weight REAL,
        sampleSize INTEGER DEFAULT 0,
        updatedAt INTEGER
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
    this.ensureColumn(db, 'manifests', 'uploadProgress', 'ALTER TABLE manifests ADD COLUMN uploadProgress INTEGER DEFAULT 0;');
    this.ensureColumn(db, 'manifests', 'ownerCommentStatus', 'ALTER TABLE manifests ADD COLUMN ownerCommentStatus TEXT;');
    this.ensureColumn(db, 'manifests', 'pinnedCommentStatus', 'ALTER TABLE manifests ADD COLUMN pinnedCommentStatus TEXT;');
    this.ensureColumn(db, 'manifests', 'ghostCommentStatus', 'ALTER TABLE manifests ADD COLUMN ghostCommentStatus TEXT;');
    this.ensureColumn(db, 'manifests', 'lastError', 'ALTER TABLE manifests ADD COLUMN lastError TEXT;');
    this.ensureColumn(db, 'manifests', 'lastUploadError', 'ALTER TABLE manifests ADD COLUMN lastUploadError TEXT;');
    this.ensureColumn(db, 'manifests', 'lastCommentError', 'ALTER TABLE manifests ADD COLUMN lastCommentError TEXT;');
    this.ensureColumn(db, 'manifests', 'lastCheckedAt', 'ALTER TABLE manifests ADD COLUMN lastCheckedAt INTEGER;');
    this.ensureColumn(db, 'manifests', 'retryCount', 'ALTER TABLE manifests ADD COLUMN retryCount INTEGER DEFAULT 0;');
    this.ensureColumn(db, 'manifests', 'sourceGeneId', 'ALTER TABLE manifests ADD COLUMN sourceGeneId TEXT;');
    this.ensureColumn(db, 'manifests', 'genomeSignature', 'ALTER TABLE manifests ADD COLUMN genomeSignature TEXT;');
    this.ensureColumn(db, 'manifests', 'learningStatus', 'ALTER TABLE manifests ADD COLUMN learningStatus TEXT;');
    this.ensureColumn(db, 'manifests', 'learningSampleStatus', 'ALTER TABLE manifests ADD COLUMN learningSampleStatus TEXT;');
    this.ensureColumn(db, 'manifests', 'learningConfidence', 'ALTER TABLE manifests ADD COLUMN learningConfidence REAL;');
    this.ensureColumn(db, 'manifests', 'learningSampleSize', 'ALTER TABLE manifests ADD COLUMN learningSampleSize INTEGER;');
    this.ensureColumn(db, 'manifests', 'learningWindow', 'ALTER TABLE manifests ADD COLUMN learningWindow TEXT;');
    this.ensureColumn(db, 'manifests', 'learningDueAt', 'ALTER TABLE manifests ADD COLUMN learningDueAt INTEGER;');
    this.ensureColumn(db, 'manifests', 'assetQualityStatus', 'ALTER TABLE manifests ADD COLUMN assetQualityStatus TEXT;');
    this.ensureColumn(db, 'manifests', 'assetQualityJson', 'ALTER TABLE manifests ADD COLUMN assetQualityJson TEXT;');
    this.ensureColumn(db, 'manifests', 'assetHash', 'ALTER TABLE manifests ADD COLUMN assetHash TEXT;');
    this.ensureColumn(db, 'manifests', 'errorCategory', 'ALTER TABLE manifests ADD COLUMN errorCategory TEXT;');
    this.ensureColumn(db, 'manifests', 'nextRetryAt', 'ALTER TABLE manifests ADD COLUMN nextRetryAt INTEGER;');
    this.ensureColumn(db, 'manifests', 'growthComplianceStatus', 'ALTER TABLE manifests ADD COLUMN growthComplianceStatus TEXT;');
    this.ensureColumn(db, 'manifests', 'growthComplianceNotes', 'ALTER TABLE manifests ADD COLUMN growthComplianceNotes TEXT;');
    this.ensureColumn(db, 'manifests', 'experimentId', 'ALTER TABLE manifests ADD COLUMN experimentId TEXT;');
    this.ensureColumn(db, 'manifests', 'experimentArm', 'ALTER TABLE manifests ADD COLUMN experimentArm TEXT;');
    this.ensureColumn(db, 'manifests', 'tags', 'ALTER TABLE manifests ADD COLUMN tags TEXT;');
    this.ensureColumn(db, 'manifests', 'playlists', 'ALTER TABLE manifests ADD COLUMN playlists TEXT;');
    this.ensureColumn(db, 'manifests', 'alteredContent', 'ALTER TABLE manifests ADD COLUMN alteredContent TEXT;');
    this.ensureColumn(db, 'manifests', 'metadataContractStatus', 'ALTER TABLE manifests ADD COLUMN metadataContractStatus TEXT;');
    this.ensureColumn(db, 'manifests', 'metadataRepairJson', 'ALTER TABLE manifests ADD COLUMN metadataRepairJson TEXT;');
    this.ensureColumn(db, 'manifests', 'metadataRepairedAt', 'ALTER TABLE manifests ADD COLUMN metadataRepairedAt INTEGER;');
    this.ensureColumn(db, 'manifests', 'updatedAt', 'ALTER TABLE manifests ADD COLUMN updatedAt INTEGER;');
    this.ensureColumn(db, 'manifests', 'leaseUntil', 'ALTER TABLE manifests ADD COLUMN leaseUntil INTEGER;');
    this.ensureColumn(db, 'manifests', 'provenance', 'ALTER TABLE manifests ADD COLUMN provenance TEXT;');
    this.ensureColumn(db, 'manifests', 'authTimestamp', 'ALTER TABLE manifests ADD COLUMN authTimestamp INTEGER;');
    
    // Universe-Centric Upgrades (Phase 5)
    this.ensureColumn(db, 'manifests', 'universeId', 'ALTER TABLE manifests ADD COLUMN universeId TEXT;');
    this.ensureColumn(db, 'manifests', 'eventId', 'ALTER TABLE manifests ADD COLUMN eventId TEXT;');
    this.ensureColumn(db, 'manifests', 'characterIds', 'ALTER TABLE manifests ADD COLUMN characterIds TEXT;');
    this.ensureColumn(db, 'manifests', 'episodeNumber', 'ALTER TABLE manifests ADD COLUMN episodeNumber INTEGER;');
    this.ensureColumn(db, 'manifests', 'canonical', 'ALTER TABLE manifests ADD COLUMN canonical INTEGER DEFAULT 1;');

    this.ensureColumn(db, 'viral_genes', 'sourceChannel', 'ALTER TABLE viral_genes ADD COLUMN sourceChannel TEXT;');
    this.ensureColumn(db, 'retention_snapshots', 'viewCount', 'ALTER TABLE retention_snapshots ADD COLUMN viewCount INTEGER;');
    this.ensureColumn(db, 'retention_snapshots', 'likeCount', 'ALTER TABLE retention_snapshots ADD COLUMN likeCount INTEGER;');
    this.ensureColumn(db, 'retention_snapshots', 'commentCount', 'ALTER TABLE retention_snapshots ADD COLUMN commentCount INTEGER;');
    this.ensureColumn(db, 'retention_snapshots', 'telemetrySource', 'ALTER TABLE retention_snapshots ADD COLUMN telemetrySource TEXT;');
    this.ensureColumn(db, 'retention_snapshots', 'firstHourVelocity', 'ALTER TABLE retention_snapshots ADD COLUMN firstHourVelocity REAL;');
    this.ensureColumn(db, 'retention_snapshots', 'shortsFeedShare', 'ALTER TABLE retention_snapshots ADD COLUMN shortsFeedShare REAL;');
    this.ensureColumn(db, 'retention_snapshots', 'rewatchRatio', 'ALTER TABLE retention_snapshots ADD COLUMN rewatchRatio REAL;');
    this.ensureColumn(db, 'retention_snapshots', 'studioMetricConfidence', 'ALTER TABLE retention_snapshots ADD COLUMN studioMetricConfidence REAL;');
    this.ensureColumn(db, 'retention_snapshots', 'rawTelemetryJson', 'ALTER TABLE retention_snapshots ADD COLUMN rawTelemetryJson TEXT;');
    this.ensureColumn(db, 'gene_fitness', 'sampleSize', 'ALTER TABLE gene_fitness ADD COLUMN sampleSize INTEGER DEFAULT 0;');
    this.ensureColumn(db, 'gene_fitness', 'confidence', 'ALTER TABLE gene_fitness ADD COLUMN confidence REAL DEFAULT 0;');
    this.ensureColumn(db, 'gene_fitness', 'firstSeenAt', 'ALTER TABLE gene_fitness ADD COLUMN firstSeenAt INTEGER;');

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

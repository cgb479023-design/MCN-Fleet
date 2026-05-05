import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { registerFleetRoutes } from '../../server/routes/fleetRoutes';
import { DatabaseService } from '../../server/services/databaseService';

describe('Fleet routes', () => {
  const testDbPath = path.join(process.cwd(), '.runtime', 'test_fleet_routes.db');
  let request: ReturnType<typeof supertest>;

  beforeEach(() => {
    const existing = (DatabaseService as any).instance;
    if (existing && typeof existing.close === 'function') {
      try { existing.close(); } catch { /* best-effort cleanup */ }
    }

    const dir = path.dirname(testDbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(testDbPath)) {
      try { fs.unlinkSync(testDbPath); } catch { /* Windows can retain short-lived WAL locks. */ }
    }

    const db = new Database(testDbPath);
    db.pragma('journal_mode = WAL');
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
        balance TEXT
      );

      CREATE TABLE IF NOT EXISTS viral_genes (
        id TEXT PRIMARY KEY,
        sourceChannel TEXT,
        apv REAL,
        keywords TEXT,
        promptStructure TEXT,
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
        createdAt INTEGER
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
        updatedAt INTEGER
      );
    `);

    db.prepare(`
      INSERT INTO channels
      (id, name, niche, uploadFrequencyHours, status, survivalTier, lifecycleState)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run('ROUTE_CH', 'Route Channel', 'AI Tech', 24, 'active', 'NORMAL', 'THINK');

    db.prepare(`
      INSERT INTO wallets (channelId, privateKey, address, balance)
      VALUES (?, ?, ?, ?)
    `).run('ROUTE_CH', '0x' + 'a'.repeat(64), '0x' + 'b'.repeat(40), '1.50');

    db.prepare(`
      INSERT INTO retention_snapshots (
        id, channelId, videoUrl, retentionRate, avdPercent, first3sHold, completionRate,
        engagementVelocity, likeRate, commentRate, trendAlignment, genomeSignature, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'RET_ROUTE',
      'ROUTE_CH',
      'https://youtu.be/route',
      0.72,
      81,
      0.84,
      0.68,
      0.42,
      0.03,
      0.02,
      0.77,
      '{"keywordCluster":["AI","Tech"]}',
      1777350000000
    );

    db.prepare(`
      INSERT INTO viral_genes (id, sourceChannel, apv, keywords, promptStructure, timestamp)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      'GENE_ROUTE',
      'ROUTE_CH',
      2.8,
      JSON.stringify(['AI', 'Tech']),
      'Seed prompt structure',
      Date.now()
    );

    db.prepare(`
      INSERT INTO viral_genes (id, sourceChannel, apv, keywords, promptStructure, timestamp)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      'GENE_PRUNED',
      'ROUTE_CH',
      0.6,
      JSON.stringify(['stale']),
      'Pruned prompt structure',
      Date.now() - 1000
    );

    db.prepare(`
      INSERT INTO gene_fitness (
        geneId, sourceChannel, status, failureReasons, selectionScore, retentionScore,
        lastApv, lastRetentionRate, lastTrendAlignment, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('GENE_ROUTE', 'ROUTE_CH', 'active', '[]', 0.74, 0.71, 2.8, 0.72, 0.77, Date.now());

    db.prepare(`
      INSERT INTO gene_fitness (
        geneId, sourceChannel, status, failureReasons, selectionScore, retentionScore,
        lastApv, lastRetentionRate, lastTrendAlignment, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'GENE_PRUNED',
      'ROUTE_CH',
      'pruned',
      JSON.stringify(['low_hook']),
      0.22,
      0.31,
      0.6,
      0.28,
      0.2,
      Date.now()
    );

    (DatabaseService as any).instance = db;

    const app = express();
    app.use(express.json());
    registerFleetRoutes(app);
    request = supertest(app);
  });

  afterAll(() => {
    const db = (DatabaseService as any).instance;
    if (db && typeof db.close === 'function') {
      try { db.close(); } catch { /* best-effort cleanup */ }
    }
    try { (DatabaseService as any).instance = undefined; } catch { /* best-effort cleanup */ }
  });

  it('returns fleet status from the production route', async () => {
    const res = await request.get('/api/fleet/status');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'ROUTE_CH', name: 'Route Channel' }),
      ])
    );
  });

  it('creates a new fleet node through the production route', async () => {
    const res = await request.post('/api/fleet/add').send({
      url: 'https://www.youtube.com/@RouteChannel',
      niche: 'Education',
    });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.data).toMatchObject({
      id: 'ROUTE_CHANNEL',
      name: 'RouteChannel',
      niche: 'Education',
    });
  });

  it('returns retention telemetry for FleetDashboard', async () => {
    const res = await request.get('/api/fleet/retention/ROUTE_CH');

    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({
      id: 'RET_ROUTE',
      channelId: 'ROUTE_CH',
      retentionRate: 0.72,
    });
  });

  it('returns ranked active genomes and hides pruned genomes', async () => {
    const res = await request.get('/api/fleet/genome-ranking/ROUTE_CH');

    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({
      id: 'GENE_ROUTE',
      sourceChannel: 'ROUTE_CH',
      fitnessStatus: 'active',
    });
    expect(res.body.data.some((gene: any) => gene.id === 'GENE_PRUNED')).toBe(false);
  });

  it('returns pruned genome records with joined prompt metadata', async () => {
    const res = await request.get('/api/fleet/pruned-genomes');

    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({
      geneId: 'GENE_PRUNED',
      status: 'pruned',
      promptStructure: 'Pruned prompt structure',
    });
    expect(res.body.data[0].failureReasons).toContain('low_hook');
  });

  it('returns failure immunity mutation state', async () => {
    const res = await request.get('/api/fleet/failure-immunity/ROUTE_CH');

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      channelId: 'ROUTE_CH',
      niche: 'AI Tech',
      failureTags: ['low_hook'],
    });
    expect(res.body.data.baseGenome).toBeTruthy();
    expect(res.body.data.mutatedGenome).toBeTruthy();
  });
});

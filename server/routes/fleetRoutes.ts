import type { Express } from 'express';
import fs from 'fs';
import { DatabaseService } from '../services/databaseService';
import { FleetManager, ChannelConfig } from '../services/fleetManager';
import { GenomeFitnessService } from '../services/GenomeFitnessService';
import { GenomeSelectorService } from '../services/GenomeSelectorService';
import { RetentionGenomeService } from '../services/RetentionGenomeService';
import { SovereignWalletService } from '../services/sovereignWalletService';
import { ViralGeneticService } from '../services/viralGeneticService';

interface PrunedGeneRow {
  geneId: string;
  sourceChannel: string;
  status: 'pruned';
  failureReasons: string | null;
  selectionScore: number;
  retentionScore: number;
  lastApv: number;
  lastRetentionRate: number;
  lastTrendAlignment: number;
  updatedAt: number;
  promptStructure?: string | null;
  keywords?: string | null;
}

const normalizeChannelId = (raw: string): string => {
  const cleaned = raw.replace(/^@/, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase() || `NODE_${Date.now().toString().slice(-6)}`;
};

function readBoolEnv(name: string, fallback: string = 'false'): boolean {
  return ['1', 'true', 'yes'].includes(String(process.env[name] ?? fallback).trim().toLowerCase());
}

const deriveChannel = (url: string, niche: string): ChannelConfig => {
  let id = `NODE_${Date.now().toString().slice(-6)}`;
  let name = 'Unknown_Node';

  try {
    const urlObj = new URL(url);
    const pathParts = urlObj.pathname.split('/').filter(Boolean);
    if (pathParts.length > 0) {
      name = pathParts[pathParts.length - 1].replace('@', '') || name;
      id = normalizeChannelId(name);
    }
  } catch {
    // Keep fallback identity for manually supplied or malformed URLs.
  }

  return {
    id,
    name,
    niche,
    uploadFrequencyHours: 24,
    status: 'active',
    survivalTier: 'NORMAL',
    birthTime: Date.now(),
    lifecycleState: 'THINK',
  };
};

export function registerFleetRoutes(app: Express) {
  const db = DatabaseService.getInstance();
  const fleetManager = new FleetManager();
  const walletService = new SovereignWalletService();
  const viralGenetic = new ViralGeneticService();
  const genomeFitness = new GenomeFitnessService();
  const genomeSelector = new GenomeSelectorService();
  const retentionGenome = new RetentionGenomeService();

  // Fleet config endpoint — read-only view of strict-real env flags
  app.get('/api/fleet/config', (_req, res) => {
    try {
      const flags = {
        E2E_REAL_MODE: readBoolEnv('E2E_REAL_MODE'),
        E2E_REAL_MODE_DEGRADED: readBoolEnv('E2E_REAL_MODE_DEGRADED'),
        E2E_ALLOW_SYNTHETIC_VIDEO: readBoolEnv('E2E_ALLOW_SYNTHETIC_VIDEO'),
        E2E_ALLOW_GHOST_UPLOAD: readBoolEnv('E2E_ALLOW_GHOST_UPLOAD'),
        E2E_FORCE_PLAN_FALLBACK: readBoolEnv('E2E_FORCE_PLAN_FALLBACK'),
        E2E_ALLOW_DB_STATUS_FALLBACK: readBoolEnv('E2E_ALLOW_DB_STATUS_FALLBACK'),
        E2E_SKIP_YT_VERIFY: readBoolEnv('E2E_SKIP_YT_VERIFY'),
        DISABLE_AUTONOMOUS_LOOP: readBoolEnv('DISABLE_AUTONOMOUS_LOOP'),
        DEFAULT_VIDEO_PLATFORM: process.env.DEFAULT_VIDEO_PLATFORM || 'geminigen',
      };
      res.json({ status: 'success', data: flags });
    } catch (error: any) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.get('/api/fleet/status', (_req, res) => {
    try {
      res.json({ status: 'success', data: fleetManager.getChannels() });
    } catch (error: any) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.post('/api/fleet/add', (req, res) => {
    try {
      const { url, niche } = req.body || {};
      if (!url || !niche) {
        return res.status(400).json({ status: 'error', error: 'URL and Niche are required' });
      }

      const channel = deriveChannel(String(url), String(niche));
      const channels = fleetManager.getChannels();
      if (!channels.some(existing => existing.id === channel.id)) {
        fleetManager.saveChannels([...channels, channel]);
      }

      walletService.recordRevenue(channel.id, '0.05');
      const profileDir = fleetManager.getProfilePath(channel.id);
      if (!fs.existsSync(profileDir)) {
        fs.mkdirSync(profileDir, { recursive: true });
      }

      res.json({ status: 'success', data: channel });
    } catch (error: any) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.post('/api/fleet/fund', (req, res) => {
    try {
      const { channelId, amount } = req.body || {};
      if (!channelId || amount === undefined || amount === null || amount === '') {
        return res.status(400).json({ status: 'error', error: 'channelId and amount are required' });
      }

      walletService.recordRevenue(String(channelId), String(amount));
      res.json({ status: 'success', message: `Successfully injected ${amount} ETH to ${channelId}` });
    } catch (error: any) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.post('/api/fleet/resuscitate', (req, res) => {
    try {
      const { channelId } = req.body || {};
      if (!channelId) {
        return res.status(400).json({ status: 'error', error: 'channelId is required' });
      }

      walletService.emergencyFund(String(channelId), '0.1');
      fleetManager.resuscitateChannel(String(channelId));
      res.json({
        status: 'success',
        message: `Willpower Resuscitation successful for ${channelId}`,
        tier: 'NORMAL',
      });
    } catch (error: any) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.get('/api/fleet/retention/:channelId', (req, res) => {
    try {
      const rows = db.prepare(`
        SELECT * FROM retention_snapshots
        WHERE channelId = ?
        ORDER BY createdAt DESC
        LIMIT 20
      `).all(req.params.channelId);
      res.json({ status: 'success', data: rows });
    } catch (error: any) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.get('/api/fleet/genome-ranking/:channelId', (req, res) => {
    try {
      const channel = fleetManager.getChannels().find(item => item.id === req.params.channelId);
      const nicheKeywords = channel?.niche.split(/[\s,，/]+/).filter(Boolean) || [];
      const rankedGenes = genomeSelector.rankGenes(
        viralGenetic.getGenes(),
        nicheKeywords,
        genomeFitness.getFitnessMap()
      );
      res.json({ status: 'success', data: rankedGenes });
    } catch (error: any) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.get('/api/fleet/pruned-genomes', (_req, res) => {
    try {
      const rows = db.prepare(`
        SELECT
          gf.*,
          vg.promptStructure,
          vg.keywords
        FROM gene_fitness gf
        LEFT JOIN viral_genes vg ON vg.id = gf.geneId
        WHERE gf.status = 'pruned'
        ORDER BY gf.updatedAt DESC
        LIMIT 20
      `).all() as PrunedGeneRow[];

      res.json({
        status: 'success',
        data: rows.map(row => ({
          ...row,
          failureReasons: row.failureReasons || '[]',
          promptStructure: row.promptStructure || '',
          keywords: row.keywords || '[]',
        })),
      });
    } catch (error: any) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.get('/api/fleet/failure-immunity/:channelId', (req, res) => {
    try {
      const channel = fleetManager.getChannels().find(item => item.id === req.params.channelId);
      const niche = channel?.niche || 'general';
      const failureSummary = genomeFitness.getRecentFailureSummary();
      const bestGene = viralGenetic.getBestGene();
      const trendReport = {
        keywords: [niche, ...(bestGene?.keywords || [])].filter(Boolean).slice(0, 8),
        topTopics: bestGene?.keywords?.slice(0, 5) || [],
        timestamp: new Date().toISOString(),
      };
      const baseGenome = retentionGenome.createGenome(niche, trendReport, bestGene?.keywords || []);
      const mutatedGenome = retentionGenome.applyFailureMutation(baseGenome, failureSummary.topReasons);

      res.json({
        status: 'success',
        data: {
          channelId: req.params.channelId,
          niche,
          failureTags: failureSummary.topReasons,
          failureSummary: failureSummary.summary,
          baseGenome,
          mutatedGenome,
        },
      });
    } catch (error: any) {
      res.status(500).json({ status: 'error', error: error.message });
    }
  });
}

import type express from 'express';
import { DatabaseService } from '../services/databaseService';
import { config } from '../config';
import { computeReadiness } from '../services/readinessService';

export function registerHealthRoutes(app: express.Application) {
  app.get('/api/health', (_req, res) => {
    try {
      const db = DatabaseService.getInstance();
      db.prepare('SELECT 1 as ok').get();
      res.json({
        status: 'ok',
        service: 'mcn-fleet',
        port: config.port,
        uptimeSec: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      });
    } catch (error: any) {
      res.status(500).json({
        status: 'error',
        service: 'mcn-fleet',
        message: error.message || 'Health check failed',
      });
    }
  });

  app.get('/api/ready', (_req, res) => {
    const report = computeReadiness();
    res.status(report.ok ? 200 : 503).json({
      status: report.ok ? 'ok' : 'degraded',
      service: 'mcn-fleet',
      port: config.port,
      timestamp: report.timestamp,
      thresholds: report.thresholds,
      checks: report.checks,
      reasons: report.reasons,
    });
  });
}


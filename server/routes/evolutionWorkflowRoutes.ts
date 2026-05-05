import type { Express, Request, Response } from 'express';
import { ClosedLoopEvolutionService } from '../services/ClosedLoopEvolutionService';
import { SysLogService } from '../services/sysLogService';

export function registerEvolutionWorkflowRoutes(app: Express): void {
  app.get('/api/evolution/sense-queue', (_req: Request, res: Response) => {
    const service = new ClosedLoopEvolutionService();
    res.json({ status: 'success', data: service.getSenseQueue() });
  });

  app.post('/api/evolution/closed-loop', async (req: Request, res: Response) => {
    try {
      const service = new ClosedLoopEvolutionService();
      const result = await service.runClosedLoop({
        channelId: req.body.channelId,
        preferredPlatform: req.body.preferredPlatform,
        collectSense: req.body.collectSense !== false,
        createManifest: req.body.createManifest !== false,
        rawPlan: req.body.rawPlan,
        senseResponses: req.body.senseResponses,
        contentProviderSequence: req.body.contentProviderSequence
      });
      res.json({ status: 'success', data: result });
    } catch (error: any) {
      SysLogService.error('[EvolutionWorkflowRoutes] Closed loop failed', { error: error.message });
      res.status(500).json({ status: 'error', message: error.message });
    }
  });
}

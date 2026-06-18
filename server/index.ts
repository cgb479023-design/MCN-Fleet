// Import the required modules
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer } from 'ws';
import http from 'http';
import { SysLogService } from './services/sysLogService';
import { registerPublishPlanRoutes } from './services/registerPublishPlanRoutes';
import { addGoogleOAuthRoutes } from './routes/googleOAuthRoutes';
import { config } from './config';
import { DopamineService } from './services/dopamineService';
import { registerExtensionVideoRelayRoutes } from './routes/extensionVideoRelayRoutes';
import { registerEvolutionWorkflowRoutes } from './routes/evolutionWorkflowRoutes';
import { registerFleetRoutes } from './routes/fleetRoutes';
import { createAuthMiddleware, createCorsMiddleware, createRateLimitMiddleware, isAuthorizedUpgradeRequest, loadSecurityConfig } from './middleware/security';
import { registerHealthRoutes } from './routes/healthRoutes';
import { registerAuthProfileRoutes } from './routes/authProfileRoutes';
import { registerE2EVerificationRoutes } from './routes/e2eVerificationRoutes';

function readBoolEnv(name: string, fallback: string = 'false'): boolean {
  return ['1', 'true', 'yes'].includes(String(process.env[name] ?? fallback).trim().toLowerCase());
}

function verifyStrictRealEnvSeal(): void {
  const realMode = readBoolEnv('E2E_REAL_MODE');
  const degraded = readBoolEnv('E2E_REAL_MODE_DEGRADED');
  if (!realMode) return;

  const strictReal = !degraded;
  const label = strictReal ? 'STRICT-REAL' : 'DEGRADED-REAL';
  SysLogService.info(`[Server] ${label} mode detected. Verifying environment seal...`);

  const fallbackFlags = [
    ['E2E_ALLOW_SYNTHETIC_VIDEO', 'false'],
    ['E2E_ALLOW_GHOST_UPLOAD', 'false'],
    ['E2E_FORCE_PLAN_FALLBACK', 'false'],
    ['E2E_ALLOW_DB_STATUS_FALLBACK', 'false'],
    ['E2E_SKIP_YT_VERIFY', 'false'],
    ['VITE_ENABLE_UI_FALLBACKS', 'false'],
    ['DISABLE_AUTONOMOUS_LOOP', 'false'],
  ];

  const violations: string[] = [];
  for (const [flag, required] of fallbackFlags) {
    const actual = String(process.env[flag] ?? 'false').trim().toLowerCase();
    if (actual !== required && !(flag === 'DISABLE_AUTONOMOUS_LOOP' && actual === '')) {
      violations.push(`${flag}=${actual} (expected ${required})`);
    }
  }

  if (violations.length > 0) {
    SysLogService.warn(`[Server] ${label} env seal VIOLATIONS: ${violations.join('; ')}`);
    if (strictReal) {
      SysLogService.warn('[Server] Strict-real proof is NOT credible with these violations. Fix .env or use .env.strict-real template.');
    }
  } else {
    SysLogService.info(`[Server] ${label} env seal verified. All fallback flags sealed.`);
  }
}

// Define the startServer function
async function startServer() {
  // Create the express app
  const app: express.Express = express();
  const server = http.createServer(app);
  const securityConfig = loadSecurityConfig();
  const requestTimeoutMs = Number(process.env.HTTP_REQUEST_TIMEOUT_MS ?? 30 * 60 * 1000);
  server.requestTimeout = requestTimeoutMs;
  server.headersTimeout = requestTimeoutMs + 5000;
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const { pathname } = new URL(request.url || '/', `http://${request.headers.host}`);
    if (pathname !== '/api/ws/logs') return;
    if (!isAuthorizedUpgradeRequest(request, securityConfig)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });
  SysLogService.setWebSocketServer(wss);

  // Use JSON middleware
  app.use(express.json({ limit: '300mb' }));
  app.use(createCorsMiddleware(securityConfig));
  app.use(createRateLimitMiddleware(securityConfig));
  app.use(createAuthMiddleware(securityConfig));
  registerHealthRoutes(app);
  registerAuthProfileRoutes(app);
  registerE2EVerificationRoutes(app);

  // Add Google OAuth2 routes to the existing Express app
  addGoogleOAuthRoutes(app);

  // Register publish plan routes
  const dopamineService = new DopamineService();
  registerPublishPlanRoutes(app, dopamineService);
  registerExtensionVideoRelayRoutes(app);
  registerEvolutionWorkflowRoutes(app);
  registerFleetRoutes(app);

  if (process.env.DISABLE_AUTONOMOUS_LOOP === 'true') {
    SysLogService.warn('[Server] RalphLoop/AutonomousLoop disabled by DISABLE_AUTONOMOUS_LOOP=true');
  } else {
    const { RalphLoopOrchestrator } = await import('./services/RalphLoopOrchestrator');
    const { AutonomousOrchestrator } = await import('./services/autonomousOrchestrator');
    const { AskStudioHarvesterService } = await import('./services/AskStudioHarvesterService');
    
    const disableAutonomousOrchestrator = process.env.DISABLE_AUTONOMOUS_ORCHESTRATOR === 'true';
    const disableAskStudioHarvester = process.env.DISABLE_ASKSTUDIO_HARVESTER === 'true';

    const ralphLoop = new RalphLoopOrchestrator();
    ralphLoop.start();

    if (disableAutonomousOrchestrator) {
      SysLogService.warn('[Server] AutonomousOrchestrator disabled by DISABLE_AUTONOMOUS_ORCHESTRATOR=true');
    } else {
      const autonomousLoop = new AutonomousOrchestrator();
      autonomousLoop.start();
    }

    if (disableAskStudioHarvester) {
      SysLogService.warn('[Server] AskStudioHarvester disabled by DISABLE_ASKSTUDIO_HARVESTER=true');
    } else {
      const harvester = new AskStudioHarvesterService();
      harvester.start();
    }

    SysLogService.info('[Server] 🚀 RalphLoop online');
  }

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  verifyStrictRealEnvSeal();

  // Listen on the configured port
  server.listen(config.port, '127.0.0.1', () => {
    SysLogService.info(`[Server] mcn-fleet listening on http://127.0.0.1:${config.port}`);
  });
}

// Start the server
startServer().catch(error => {
  console.error('Failed to start server:', error);
  process.exit(1);
});

// Export the startServer function for testing
export { startServer };

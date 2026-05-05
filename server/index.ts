// Import the required modules
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer } from 'ws';
import http from 'http';
import { SysLogService } from './services/sysLogService';
import { registerPublishPlanRoutes } from './services/registerPublishPlanRoutes';
import { addGoogleOAuthRoutes } from './routes/googleOAuthRoutes';
import { DatabaseService } from './services/databaseService';
import { config } from './config';
import { DopamineService } from './services/dopamineService';
import { registerExtensionVideoRelayRoutes } from './routes/extensionVideoRelayRoutes';
import { RalphLoopOrchestrator } from './services/RalphLoopOrchestrator';
import { registerEvolutionWorkflowRoutes } from './routes/evolutionWorkflowRoutes';
import { registerFleetRoutes } from './routes/fleetRoutes';
import { createAuthMiddleware, createCorsMiddleware, createRateLimitMiddleware, isAuthorizedUpgradeRequest, loadSecurityConfig } from './middleware/security';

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

  // Add Google OAuth2 routes to the existing Express app
  addGoogleOAuthRoutes(app);

  // Register publish plan routes
  const dopamineService = new DopamineService();
  registerPublishPlanRoutes(app, dopamineService);
  registerExtensionVideoRelayRoutes(app);
  registerEvolutionWorkflowRoutes(app);
  registerFleetRoutes(app);

  if (process.env.DISABLE_AUTONOMOUS_LOOP === 'true') {
    SysLogService.warn('[Server] RalphLoop disabled by DISABLE_AUTONOMOUS_LOOP=true');
  } else {
    const ralphLoop = new RalphLoopOrchestrator();
    ralphLoop.start();
  }

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // Listen on the configured port
  server.listen(config.port, () => {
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

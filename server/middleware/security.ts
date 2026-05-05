import type express from 'express';
import type http from 'http';

type SecurityConfig = {
  authToken?: string;
  enableAuth: boolean;
  enableRateLimit: boolean;
  rateLimitWindowMs: number;
  rateLimitMax: number;
  corsAllowedOrigins: string[] | null;
};

function normalizeToken(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function extractBearerToken(authorizationHeader: unknown): string {
  const header = normalizeToken(authorizationHeader);
  if (!header) return '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function getClientToken(req: Pick<express.Request, 'headers'>): string {
  return (
    extractBearerToken(req.headers.authorization) ||
    normalizeToken(req.headers['x-mcn-fleet-token']) ||
    ''
  );
}

export function loadSecurityConfig(): SecurityConfig {
  const authToken = normalizeToken(process.env.MCN_AUTH_TOKEN);
  const corsRaw = normalizeToken(process.env.CORS_ALLOWED_ORIGINS);
  const corsAllowedOrigins = corsRaw
    ? corsRaw.split(',').map((item) => item.trim()).filter(Boolean)
    : null;

  const isProd = process.env.NODE_ENV === 'production';
  const enableAuth = Boolean(authToken);
  const enableRateLimit = isProd && normalizeToken(process.env.ENABLE_RATE_LIMIT || 'true') !== 'false';
  const rateLimitWindowMs = Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60_000);
  const rateLimitMax = Number(process.env.RATE_LIMIT_MAX ?? 240);

  return {
    authToken: authToken || undefined,
    enableAuth,
    enableRateLimit,
    rateLimitWindowMs: Number.isFinite(rateLimitWindowMs) && rateLimitWindowMs > 0 ? rateLimitWindowMs : 60_000,
    rateLimitMax: Number.isFinite(rateLimitMax) && rateLimitMax > 0 ? rateLimitMax : 240,
    corsAllowedOrigins
  };
}

function isHealthPath(pathname: string): boolean {
  return pathname === '/api/health';
}

function isAuthPath(pathname: string): boolean {
  return pathname.startsWith('/api/') || pathname.startsWith('/auth/');
}

export function createCorsMiddleware(config: SecurityConfig): express.RequestHandler {
  return (req, res, next) => {
    if (!config.corsAllowedOrigins) return next();
    const origin = normalizeToken(req.headers.origin);
    if (!origin) return next();
    if (!config.corsAllowedOrigins.includes(origin)) return next();

    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-MCN-Fleet-Token');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}

export function createRateLimitMiddleware(config: SecurityConfig): express.RequestHandler {
  const buckets = new Map<string, { windowStart: number; count: number }>();

  return (req, res, next) => {
    if (!config.enableRateLimit) return next();

    const pathname = req.path || '';
    if (isHealthPath(pathname)) return next();
    if (!isAuthPath(pathname)) return next();

    const key = `${req.ip}:${pathname.split('/').slice(0, 3).join('/')}`;
    const now = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || now - bucket.windowStart >= config.rateLimitWindowMs) {
      buckets.set(key, { windowStart: now, count: 1 });
      return next();
    }

    bucket.count += 1;
    if (bucket.count > config.rateLimitMax) {
      res.status(429).json({ error: 'rate_limited' });
      return;
    }

    next();
  };
}

export function createAuthMiddleware(config: SecurityConfig): express.RequestHandler {
  return (req, res, next) => {
    if (!config.enableAuth || !config.authToken) return next();

    const pathname = req.path || '';
    if (isHealthPath(pathname)) return next();
    if (!isAuthPath(pathname)) return next();

    const token = getClientToken(req);
    if (token && token === config.authToken) return next();

    res.status(401).json({ error: 'unauthorized' });
  };
}

export function isAuthorizedUpgradeRequest(
  req: http.IncomingMessage,
  config: SecurityConfig
): boolean {
  if (!config.enableAuth || !config.authToken) return true;
  const url = req.url || '/';
  const pathname = new URL(url, `http://${req.headers.host || 'localhost'}`).pathname;
  if (pathname === '/api/ws/logs') {
    const token = extractBearerToken(req.headers.authorization) || normalizeToken(req.headers['x-mcn-fleet-token']);
    return Boolean(token) && token === config.authToken;
  }
  return true;
}


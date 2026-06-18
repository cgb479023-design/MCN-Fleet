import type express from 'express';
import fs from 'fs';
import path from 'path';

interface ProfileStatus {
  name: string;
  role: string;
  profileActive: boolean;
  capabilities: string[];
  lastVerified: string | null;
  userDataDir: string;
}

const PREFLIGHT_DIR = path.join(process.cwd(), '.runtime', 'strict-real-preflight');

const KNOWN_PROFILES: Record<string, { role: string; userDataDir: string; capabilities: string[]; reportNames: string[] }> = {
  askstudio: {
    role: 'generation',
    userDataDir: path.join(process.cwd(), '.playwright-userData', 'askstudio'),
    capabilities: ['video-generation', 'thumbnail-generation', 'prompt-generation'],
    reportNames: ['askstudio'],
  },
  karen: {
    role: 'upload',
    userDataDir: path.join(process.cwd(), '.playwright-fleet', 'profile_KAREN_AI'),
    capabilities: ['video-upload', 'comment-posting', 'pinned-comment', 'ghost-comment'],
    reportNames: ['karen', 'karen_ai'],
  },
};

function readLatestPreflightArtifact(profileKey: string): { authorized: boolean; checkedAt: string | null } | null {
  if (!fs.existsSync(PREFLIGHT_DIR)) return null;

  const candidates = new Set([
    profileKey.toLowerCase(),
    ...(KNOWN_PROFILES[profileKey.toLowerCase()]?.reportNames ?? []),
  ]);

  try {
    const files = fs.readdirSync(PREFLIGHT_DIR)
      .filter(f => f.startsWith('strict_real_auth_') && f.endsWith('.json'))
      .sort()
      .reverse();

    for (const file of files) {
      const content = fs.readFileSync(path.join(PREFLIGHT_DIR, file), 'utf-8');
      const report = JSON.parse(content);
      const match = report.results?.find((r: any) => candidates.has(String(r.name ?? '').toLowerCase()));
      if (match) {
        return {
          authorized: match.status === 'AUTHORIZED',
          checkedAt: match.checkedAt ?? null,
        };
      }
    }
  } catch {
    // Artifact unreadable, fall through
  }

  return null;
}

function getProfileStatus(profileKey: string): ProfileStatus | null {
  const profile = KNOWN_PROFILES[profileKey.toLowerCase()];
  if (!profile) return null;

  const dirExists = fs.existsSync(profile.userDataDir);
  const preflight = readLatestPreflightArtifact(profileKey);

  return {
    name: profileKey.toLowerCase(),
    role: profile.role,
    profileActive: dirExists && (preflight?.authorized ?? false),
    capabilities: profile.capabilities,
    lastVerified: preflight?.checkedAt ?? null,
    userDataDir: profile.userDataDir,
  };
}

export function registerAuthProfileRoutes(app: express.Express): void {
  app.get('/api/auth/profile/:profile', (req, res) => {
    const profileKey = req.params.profile?.toLowerCase();
    if (!profileKey) {
      res.status(400).json({ status: 'error', message: 'Profile name required' });
      return;
    }

    const status = getProfileStatus(profileKey);
    if (!status) {
      res.status(404).json({ status: 'error', message: `Unknown profile: ${profileKey}. Available: ${Object.keys(KNOWN_PROFILES).join(', ')}` });
      return;
    }

    res.json({ status: 'success', data: status });
  });

  app.get('/api/auth/profiles', (_req, res) => {
    const profiles = Object.keys(KNOWN_PROFILES).map(key => getProfileStatus(key));
    const allAuthorized = profiles.every(p => p?.profileActive === true);

    res.json({
      status: 'success',
      data: {
        allAuthorized,
        profiles,
      },
    });
  });
}

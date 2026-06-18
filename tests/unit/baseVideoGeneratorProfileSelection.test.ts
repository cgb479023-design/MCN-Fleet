import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { BaseVideoGenerator } from '../../server/matrix/generators/BaseVideoGenerator';

class TestGenerator extends BaseVideoGenerator {
  constructor(platformName: string, channelId: string) {
    super(platformName, channelId);
  }

  public getSelectedProfileDir(): string {
    return this.userDataDir;
  }
}

describe('BaseVideoGenerator profile selection', () => {
  const originalCwd = process.cwd();
  let tempRoot = '';

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mcn-base-video-generator-'));
    process.chdir(tempRoot);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('prefers the shared chromium fleet profile even when legacy firefox files are present', () => {
    const sharedFleetDir = path.join(tempRoot, '.playwright-fleet', 'profile_GEMINIGEN');
    const legacyPlatformDir = path.join(tempRoot, '.playwright-fleet', 'profile_GeminiGen_GEMINIGEN');

    fs.mkdirSync(path.join(sharedFleetDir, 'Default', 'Network'), { recursive: true });
    fs.writeFileSync(path.join(sharedFleetDir, 'Local State'), '{}', 'utf8');
    fs.writeFileSync(path.join(sharedFleetDir, 'Default', 'Preferences'), '{}', 'utf8');
    fs.writeFileSync(path.join(sharedFleetDir, 'Default', 'Network', 'Cookies'), '', 'utf8');
    fs.writeFileSync(path.join(sharedFleetDir, 'prefs.js'), '', 'utf8');
    fs.writeFileSync(path.join(sharedFleetDir, 'cookies.sqlite'), '', 'utf8');

    fs.mkdirSync(path.join(legacyPlatformDir, 'Default'), { recursive: true });
    fs.writeFileSync(path.join(legacyPlatformDir, 'Local State'), '{}', 'utf8');

    const generator = new TestGenerator('GeminiGen', 'GEMINIGEN');

    expect(generator.getSelectedProfileDir()).toBe(sharedFleetDir);
  });
});

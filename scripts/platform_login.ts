/**
 * Open a persistent browser profile for manual platform login.
 *
 * Usage:
 *   npx tsx scripts/platform_login.ts [flow|geminigen|seedance|all] [--auto-save-ready]
 *
 * After login is complete, press Ctrl+C in this terminal so Playwright can
 * close the browser context and persist the session files.
 */
import fs from 'fs';
import path from 'path';
import { chromium, type BrowserContext, type Page } from 'playwright';

type PlatformKey = 'flow' | 'geminigen' | 'seedance';

interface PlatformConfig {
    name: string;
    profileDir: string;
    loginUrl: string;
    readyPattern: RegExp;
    loginPattern: RegExp;
}

interface PlatformSession {
    context: BrowserContext;
    page: Page;
    platform: PlatformConfig;
}

const PLATFORMS: Record<PlatformKey, PlatformConfig> = {
    flow: {
        name: 'Google Flow',
        profileDir: path.join(process.cwd(), '.playwright-fleet', 'profile_GOOGLE_FLOW'),
        loginUrl: 'https://labs.google/fx/tools/flow',
        readyPattern: /Flow|New project|Veo|Flow TV|Nano Banana/i,
        loginPattern: /accounts\.google\.com|sign in|log in|choose an account|iniciar sesi|inicia sesi|selecciona una cuenta|sesi.n cerrada/i
    },
    geminigen: {
        name: 'Geminigen',
        profileDir: path.join(process.cwd(), '.playwright-fleet', 'profile_GEMINIGEN'),
        loginUrl: 'https://geminigen.ai/veo',
        readyPattern: /Veo|video|generate|history|studio/i,
        loginPattern: /login|sign in|sign up|captcha|turnstile|cloudflare/i
    },
    seedance: {
        name: 'SeeDance',
        profileDir: path.join(process.cwd(), '.playwright-fleet', 'profile_SEEDANCE'),
        loginUrl: 'https://xyq.jianying.com/home?tab_name=home',
        readyPattern: /Seedance|Agent|history|workspace|asset|generate|create|video/i,
        loginPattern: /login|signin|passport|sso|captcha|verify|ServiceLogin/i
    },
    askstudio: {
        name: 'AskStudio',
        profileDir: path.join(process.cwd(), '.playwright-fleet', 'profile_AskStudio'),
        loginUrl: 'https://studio.youtube.com/',
        readyPattern: /Channel dashboard|Analytics|Content|Ask Studio|How can I help/i,
        loginPattern: /accounts\.google\.com|sign in|log in|choose an account|iniciar sesi|inicia sesi|selecciona una cuenta|sesi.n cerrada/i
    }
};

function isPlatformKey(value: string): value is PlatformKey {
    return Object.prototype.hasOwnProperty.call(PLATFORMS, value);
}

async function openPlatform(key: PlatformKey): Promise<PlatformSession> {
    const platform = PLATFORMS[key];
    fs.mkdirSync(platform.profileDir, { recursive: true });

    console.log('');
    console.log(`[LOGIN] opening ${platform.name}`);
    console.log(`[LOGIN] profile=${platform.profileDir}`);
    console.log(`[LOGIN] url=${platform.loginUrl}`);

    const context = await chromium.launchPersistentContext(platform.profileDir, {
        headless: false,
        viewport: { width: 1280, height: 800 },
        args: [
            '--disable-blink-features=AutomationControlled',
            '--no-sandbox'
        ]
    });

    const page = await context.newPage();
    await page.goto(platform.loginUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    console.log(`[LOGIN] ${platform.name} is open. Complete login/OAuth in the browser.`);

    return { context, page, platform };
}

async function waitForReadyAndSave(sessions: PlatformSession[]): Promise<boolean> {
    const deadline = Date.now() + 10 * 60 * 1000;
    const readyCounts = new Map<PlatformSession, number>();

    while (Date.now() < deadline) {
        for (const session of sessions) {
            const body = await session.page.locator('body').innerText({ timeout: 3000 }).catch(() => '');
            const evidence = `${session.page.url()}\n${body}`;
            const isReady = session.platform.readyPattern.test(evidence) && !session.platform.loginPattern.test(evidence);
            if (isReady) {
                const count = (readyCounts.get(session) || 0) + 1;
                readyCounts.set(session, count);
                console.log(`[LOGIN] ${session.platform.name} ready check ${count}/4.`);
            } else {
                readyCounts.set(session, 0);
            }
        }

        if (sessions.every((session) => (readyCounts.get(session) || 0) >= 4)) {
            await new Promise((resolve) => setTimeout(resolve, 5000));
            await closeSessions(sessions);
            return true;
        }

        await new Promise((resolve) => setTimeout(resolve, 3000));
    }

    return false;
}

async function closeSessions(sessions: PlatformSession[]): Promise<void> {
    console.log('');
    console.log('[LOGIN] closing browsers and saving sessions...');
    for (const session of sessions) {
        try {
            await session.context.close();
            console.log(`[LOGIN] saved ${session.platform.name}`);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.error(`[LOGIN] failed to close ${session.platform.name}: ${message}`);
        }
    }
    console.log('[LOGIN] done. You can now rerun preflight or live generation.');
}

async function main(): Promise<void> {
    const rawArgs = process.argv.slice(2);
    const autoSaveReady = rawArgs.includes('--auto-save-ready');
    const target = (rawArgs.find((arg) => !arg.startsWith('--')) || 'all').toLowerCase();
    const keys = target === 'all'
        ? Object.keys(PLATFORMS) as PlatformKey[]
        : isPlatformKey(target)
            ? [target]
            : [];

    if (keys.length === 0) {
        throw new Error('Usage: npx tsx scripts/platform_login.ts [flow|geminigen|seedance|all]');
    }

    console.log('[LOGIN] MCN Fleet persistent platform login');
    console.log('[LOGIN] Press Ctrl+C here after the browser login is complete.');

    const sessions: PlatformSession[] = [];
    for (const key of keys) {
        const session = await openPlatform(key);
        sessions.push(session);
        await new Promise((resolve) => setTimeout(resolve, 2000));
    }

    if (autoSaveReady) {
        console.log('[LOGIN] auto-save is enabled. Complete login and leave the browser on the platform home page.');
        const saved = await waitForReadyAndSave(sessions);
        if (!saved) {
            throw new Error('Timed out waiting for all platforms to become ready.');
        }
        return;
    }

    process.once('SIGINT', async () => {
        await closeSessions(sessions);
        process.exit(0);
    });

    await new Promise(() => undefined);
}

main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[LOGIN] fatal: ${message}`);
    process.exit(1);
});

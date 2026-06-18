import { chromium, BrowserContext, Page } from 'playwright';
import path from 'path';
import fs from 'fs';
import { SysLogService } from './sysLogService';
import { StealthProfile } from '../matrix/StealthProfile';
import { VideoPromptSanitizer } from './VideoPromptSanitizer';

import { DflLearningService } from './dflLearningService';
import { AutoPivotService } from './autoPivotService';

/**
 * GeminigenVeoService — AI video generation via Geminigen.ai (Veo 3.1 / Sora 2)
 * 
 * Platform: https://geminigen.ai/veo
 * API Base: https://api.geminigen.ai/api
 * Auth: Google OAuth + Supabase session
 * Anti-bot: Cloudflare Turnstile
 * 
 * Strategy: Playwright UI automation for login/Turnstile bypass,
 *           then REST API calls for actual video generation.
 */

interface GenerationTask {
    id: string;
    status: 'pending' | 'processing' | 'completed' | 'failed';
    videoUrl?: string;
    progress?: number;
}

export class GeminigenVeoService {
    private context: BrowserContext | null = null;
    private page: Page | null = null;
    private readonly profileDir: string;
    private readonly downloadDir: string;
    private readonly API_BASE = 'https://api.geminigen.ai/api';
    private authToken: string | null = null;

    constructor() {
        this.profileDir = path.join(process.cwd(), '.playwright-fleet', 'profile_GEMINIGEN');
        this.downloadDir = path.join(process.cwd(), 'downloads', 'geminigen');
    }

    /**
     * Initialize persistent browser context for Geminigen.
     */
    private async init(): Promise<void> {
        if (this.context && this.page) return;

        if (!fs.existsSync(this.downloadDir)) {
            fs.mkdirSync(this.downloadDir, { recursive: true });
        }

        SysLogService.info('[Geminigen] Launching persistent browser context...');
        const fingerprint = StealthProfile.generate('GEMINIGEN');

        this.context = await chromium.launchPersistentContext(this.profileDir, {
            headless: true,
            viewport: fingerprint.viewport,
            userAgent: fingerprint.userAgent,
            locale: fingerprint.locale,
            timezoneId: fingerprint.timezone,
            acceptDownloads: true,
            args: [
                '--disable-blink-features=AutomationControlled',
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--mute-audio'
            ]
        });

        await this.context.addInitScript(StealthProfile.getInjectionScript(fingerprint));
        this.page = await this.context.newPage();
        this.page.setDefaultTimeout(60000);
    }

    /**
     * Generate video using Geminigen's Veo 3.1 engine.
     */
    public async generateVideo(
        channelId: string,
        prompt: string,
        model: 'veo3.1' | 'sora2' | 'grok' = 'veo3.1'
    ): Promise<string> {
        // Enforce latest DFL strategy weights and pivot overrides
        const dflContext = DflLearningService.getStrategyContext();
        const pivotRec = AutoPivotService.assessPivot();
        const enrichedPrompt = [
            prompt,
            dflContext,
            pivotRec.shouldPivot ? pivotRec.promptOverride : ''
        ].filter(Boolean).join('\n');

        const sanitizedPrompt = VideoPromptSanitizer.sanitize(enrichedPrompt, `geminigen:${channelId}`);
        SysLogService.info(`[Geminigen] [${channelId}] Starting ${model} video generation...`);
        SysLogService.info(`[Geminigen] [${channelId}] Prompt: "${sanitizedPrompt.substring(0, 80)}..."`);

        await this.init();
        if (!this.page) throw new Error('[Geminigen] Browser page not initialized');

        try {
            await this.ensureLoggedIn();
            SysLogService.info(`[Geminigen] [${channelId}] Navigating to video generation...`);
            await this.page.goto('https://geminigen.ai/veo', {
                waitUntil: 'domcontentloaded',
                timeout: 20000
            });
            await this.waitForSettledPage();
            await this.selectModel(model);
            SysLogService.info(`[Geminigen] [${channelId}] Entering prompt...`);
            await this.inputPrompt(sanitizedPrompt);
            await this.handleTurnstile();
            SysLogService.info(`[Geminigen] [${channelId}] Triggering generation...`);
            await this.clickGenerate();

            SysLogService.info(`[Geminigen] [${channelId}] Waiting for ${model} to generate video (1-10 minutes)...`);
            const completed = await this.waitForGeneration(channelId);
            if (!completed) {
                throw new Error(`Video generation timed out after 10 minutes`);
            }

            SysLogService.info(`[Geminigen] [${channelId}] Downloading generated video...`);
            const outputPath = await this.downloadResult(channelId);

            SysLogService.info(`[Geminigen] [${channelId}] ✅ Video ready: ${outputPath}`);
            return outputPath;

        } catch (error: any) {
            SysLogService.error(`[Geminigen] [${channelId}] Generation failed: ${error.message}`);
            try {
                const screenshotPath = path.join(process.cwd(), `geminigen_error_${channelId}_${Date.now()}.png`);
                await this.page!.screenshot({ path: screenshotPath, fullPage: true });
                SysLogService.info(`[Geminigen] Error screenshot: ${screenshotPath}`);
            } catch { /* ignore */ }
            throw error;
        }
    }

    private async ensureLoggedIn(): Promise<void> {
        if (!this.page) return;
        await this.page.goto('https://geminigen.ai/veo', { waitUntil: 'domcontentloaded', timeout: 15000 });
        await this.waitForSettledPage();

        const loginStatus = await this.page.evaluate(() => {
            const body = document.body.textContent || '';
            const hasProfile = document.querySelector('[class*="avatar"], [class*="user"], [class*="profile"]');
            const hasLoginBtn = body.includes('Sign in') || body.includes('Log in') || body.includes('Google');
            if (hasProfile) return 'logged_in';
            if (hasLoginBtn) return 'needs_login';
            return 'unknown';
        });

        if (loginStatus === 'needs_login') {
            SysLogService.info('[Geminigen] Attempting Google OAuth login...');
            const googleLogin = await this.page.$('button:has-text("Google"), button:has-text("Sign in"), [class*="google"], [data-provider="google"]');
            if (googleLogin) {
                await googleLogin.click();
                await this.waitForSettledPage();
                await this.waitForSettledPage();
            }
        } else {
            SysLogService.info('[Geminigen] Already logged in');
        }
    }

    private async selectModel(model: string): Promise<void> {
        if (!this.page) return;
        const modelLabels: Record<string, string[]> = {
            'veo3.1': ['Veo 3.1', 'Veo', 'veo3', 'Veo 3.1 Fast'],
            'sora2': ['Sora 2', 'Sora', 'sora2'],
            'grok': ['Grok', 'grok']
        };
        const labels = modelLabels[model] || [model];
        for (const label of labels) {
            try {
                const btn = await this.page.$(`:text("${label}")`);
                if (btn) {
                    await btn.click();
                    SysLogService.info(`[Geminigen] Selected model: ${label}`);
                    await this.page.waitForTimeout(1000);
                    return;
                }
            } catch { continue; }
        }
    }

    private async inputPrompt(prompt: string): Promise<void> {
        if (!this.page) return;
        const selectors = ['textarea[placeholder*="prompt" i]', 'textarea[placeholder*="describe" i]', 'textarea', '[contenteditable="true"]'];
        for (const selector of selectors) {
            try {
                const el = await this.page.$(selector);
                if (el && await el.isVisible()) {
                    await el.click();
                    await el.fill('');
                    await el.type(prompt, { delay: 15 });
                    return;
                }
            } catch { continue; }
        }
    }

    private async handleTurnstile(): Promise<void> {
        if (!this.page) return;
        const hasTurnstile = await this.page.evaluate(() => !!document.querySelector('[class*="turnstile"], iframe[src*="turnstile"]'));
        if (hasTurnstile) {
            SysLogService.info('[Geminigen] Cloudflare Turnstile detected, waiting for auto-solve...');
            await this.page.waitForTimeout(8000);
        }
    }

    private async clickGenerate(): Promise<void> {
        if (!this.page) return;
        const buttonTexts = ['Generate', 'Create', 'Submit', 'Start', 'Create Video'];
        for (const text of buttonTexts) {
            try {
                const btn = await this.page.$(`:text("${text}")`);
                if (btn && await btn.isVisible()) {
                    await btn.click();
                    return;
                }
            } catch { continue; }
        }
    }

    private async waitForGeneration(channelId: string, maxWaitMs = 600000): Promise<boolean> {
        if (!this.page) return false;
        const startTime = Date.now();
        while (Date.now() - startTime < maxWaitMs) {
            const status = await this.safeEvaluate(() => {
                const body = document.body.textContent || '';
                const videos = document.querySelectorAll('video');
                for (const v of videos) { if (v.src && (v.src.startsWith('http') || v.src.startsWith('blob:'))) return 'VIDEO_READY'; }
                const downloadBtn = Array.from(document.querySelectorAll('button, a, [class*="download"]')).find(el => (el instanceof HTMLAnchorElement && el.hasAttribute('download')) || el.textContent?.toLowerCase().includes('download'));
                if (downloadBtn) return 'DOWNLOAD_READY';
                if (body.match(/generating|processing|creating|rendering|queued/i)) return 'GENERATING';
                if (body.match(/error|failed|quota|limit/i)) return 'ERROR';
                return 'WAITING';
            }, 'WAITING');

            if (status === 'VIDEO_READY' || status === 'DOWNLOAD_READY') return true;
            if (status === 'ERROR') return false;
            
            const elapsed = Math.round((Date.now() - startTime) / 1000);
            SysLogService.info(`[Geminigen] [${channelId}] ${status} (${elapsed}s)`);
            await this.page.waitForTimeout(5000);
        }
        return false;
    }

    private async downloadResult(channelId: string): Promise<string> {
        if (!this.page) throw new Error('Page not initialized');
        const outputPath = path.join(this.downloadDir, `geminigen_${channelId}_${Date.now()}.mp4`);
        const videoSrc = await this.page.evaluate(() => {
            const v = document.querySelector('video');
            if (v && v.src && v.src.startsWith('http')) return v.src;
            const a = document.querySelector('a[href*=".mp4"]');
            if (a) return (a as HTMLAnchorElement).href;
            return null;
        });

        if (videoSrc) {
            const response = await this.page.request.get(videoSrc);
            fs.writeFileSync(outputPath, await response.body());
            return outputPath;
        }

        const blobData = await this.page.evaluate(async () => {
            const v = document.querySelector('video');
            if (v && v.src && v.src.startsWith('blob:')) {
                const resp = await fetch(v.src);
                const blob = await resp.blob();
                return new Promise<string>((resolve) => {
                    const reader = new FileReader();
                    reader.onloadend = () => resolve(reader.result as string);
                    reader.readAsDataURL(blob);
                });
            }
            return null;
        });

        if (blobData) {
            const base64 = (blobData as string).split(',')[1];
            fs.writeFileSync(outputPath, Buffer.from(base64, 'base64'));
            return outputPath;
        }

        throw new Error('Could not download generated video');
    }

    public async cleanup(): Promise<void> {
        if (this.context) {
            await this.context.close();
            this.context = null;
            this.page = null;
        }
    }

    private async waitForSettledPage(extraDelayMs = 1500): Promise<void> {
        if (!this.page) return;
        await this.page.waitForLoadState('domcontentloaded').catch(() => undefined);
        await this.page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
        await this.handlePopups();
        await this.page.waitForTimeout(extraDelayMs);
    }

    private async handlePopups(): Promise<void> {
        if (!this.page) return;
        try {
            // Dismiss common marketing popups (e.g. Grok Max, SPECIAL COMBO)
            const dismissSelectors = [
                'button:has-text("OK")',
                'button:has-text("Close")',
                'button:has-text("Dismiss")',
                '[aria-label*="close" i]',
                '[class*="close" i] button',
                '.modal-close',
                '.popup-close'
            ];

            for (const selector of dismissSelectors) {
                const btn = await this.page.$(selector);
                if (btn && await btn.isVisible()) {
                    await btn.click();
                    SysLogService.info(`[Geminigen] Dismissed popup via: ${selector}`);
                    await this.page.waitForTimeout(500);
                }
            }
        } catch { /* ignore */ }
    }

    private async safeEvaluate<T>(fn: () => T, fallback: T, retries = 3): Promise<T> {
        if (!this.page) return fallback;
        for (let attempt = 0; attempt < retries; attempt++) {
            try {
                return await this.page.evaluate(fn);
            } catch {
                await this.waitForSettledPage(1000);
            }
        }
        return fallback;
    }
}

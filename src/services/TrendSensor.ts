import { chromium, Page, Browser } from 'playwright';

export interface TrendReport {
    keywords: string[];
    topTopics: string[];
    timestamp: string;
}

/**
 * Hardened TrendSensor V2.0
 * Optimized for resilience against network timeouts and bot detection.
 */
export class TrendSensor {
    private static readonly FALLBACK_KEYWORDS = [
        'AI News', 'Tech Revolution', 'Digital Transformation', 
        'Future of Work', 'Cyberpunk Aesthetics', 'Smart Living'
    ];

    static async getTrendingKeywords(niche: string = ''): Promise<TrendReport> {
        console.log(`[TrendSensor] 🔍 Sensing YouTube trends for niche: ${niche || 'General'}...`);
        
        let browser: Browser | null = null;
        try {
            const launchOptions: any = { 
                headless: true,
                args: ['--no-sandbox', '--disable-setuid-sandbox']
            };

            // Inject Global Proxy if available
            if (process.env.GLOBAL_PROXY) {
                console.log(`[TrendSensor] Routing via proxy: ${process.env.GLOBAL_PROXY}`);
                launchOptions.proxy = { server: process.env.GLOBAL_PROXY };
            }

            browser = await chromium.launch(launchOptions);
            const context = await browser.newContext({
                userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
            });
            const page = await context.newPage();

            // Set a strict but reasonable navigation timeout
            const navTimeout = parseInt(process.env.PLAYWRIGHT_NAV_TIMEOUT || '30000', 10);
            page.setDefaultNavigationTimeout(navTimeout);

            // 1. Navigate to YouTube Trending with loose wait state
            console.log('[TrendSensor] Navigating to YouTube Trending...');
            await page.goto('https://www.youtube.com/feed/trending', { waitUntil: 'domcontentloaded' });
            
            // Wait for at least one video title to appear instead of networkidle
            try {
                await page.waitForSelector('#video-title', { timeout: 10000 });
            } catch (e) {
                console.warn('[TrendSensor] Main selector timeout, proceeding with current DOM state.');
            }
            
            const keywords = await this.extractVideoTitles(page, 10);

            // 2. If niche provided, check search suggestions (fast path)
            let nicheKeywords: string[] = [];
            if (niche) {
                console.log(`[TrendSensor] Checking niche suggestions for: ${niche}`);
                await page.goto('https://www.youtube.com', { waitUntil: 'domcontentloaded' });
                const searchBox = page.locator('input[name="search_query"]');
                if (await searchBox.count() > 0) {
                    await searchBox.fill(niche);
                    await page.waitForTimeout(800); // Wait for dropdown
                    nicheKeywords = await page.evaluate(() => {
                        const suggestions = Array.from(document.querySelectorAll('.sbqs_c, .sbsb_d, [role="presentation"] .yt-core-attributed-string'));
                        return suggestions.map(s => s.textContent?.trim() || '').filter(s => s.length > 2);
                    });
                }
            }

            const uniqueKeywords = Array.from(new Set([...keywords, ...nicheKeywords]));

            if (uniqueKeywords.length === 0) {
                throw new Error('Zero keywords extracted from physical sensing.');
            }

            return {
                keywords: uniqueKeywords.slice(0, 15),
                topTopics: keywords.slice(0, 5),
                timestamp: new Date().toISOString()
            };

        } catch (error: any) {
            console.error('[TrendSensor] Physical Sensing Failed. Triggering Immutable Fallback.', { error: error.message });
            
            // IMMUTABLE FALLBACK: Ensure the orchestrator never stops
            const nicheBase = niche ? [niche, `${niche} 2026`, `${niche} review`] : [];
            return {
                keywords: [...nicheBase, ...this.FALLBACK_KEYWORDS],
                topTopics: [niche || 'Technology'],
                timestamp: new Date().toISOString()
            };
        } finally {
            if (browser) await browser.close();
        }
    }

    private static async extractVideoTitles(page: Page, limit: number): Promise<string[]> {
        return page.evaluate((max) => {
            const selectors = ['#video-title', '.yt-core-attributed-string', 'h3 a'];
            const results: string[] = [];
            
            for (const selector of selectors) {
                const elements = Array.from(document.querySelectorAll(selector));
                for (const el of elements) {
                    const text = el.textContent?.trim();
                    if (text && text.length > 5 && !results.includes(text)) {
                        results.push(text);
                    }
                    if (results.length >= max) break;
                }
                if (results.length >= max) break;
            }
            return results;
        }, limit);
    }
}

import { chromium, Page } from 'playwright';

export interface TrendReport {
    keywords: string[];
    topTopics: string[];
    timestamp: string;
}

export class TrendSensor {
    static async getTrendingKeywords(niche: string = ''): Promise<TrendReport> {
        console.log(`🔍 Sensing YouTube trends for niche: ${niche || 'General'}...`);
        const browser = await chromium.launch({ headless: true });
        const context = await browser.newContext();
        const page = await context.newPage();

        try {
            // Navigate to YouTube Trending
            await page.goto('https://www.youtube.com/feed/trending', { waitUntil: 'networkidle' });
            
            const keywords = await this.extractVideoTitles(page, 10);

            // If niche provided, also check search suggestions
            let nicheKeywords: string[] = [];
            if (niche) {
                await page.goto('https://www.youtube.com', { waitUntil: 'networkidle' });
                const searchBox = page.getByRole('combobox', { name: /search/i }).or(page.locator('input[name="search_query"]'));
                await searchBox.waitFor({ state: 'visible', timeout: 10000 });
                await searchBox.fill(niche);
                await page.waitForTimeout(1000);
                nicheKeywords = await page.evaluate(() => {
                    const suggestions = Array.from(document.querySelectorAll('.sbqs_c, .sbsb_d')).slice(0, 5);
                    return suggestions.map(s => s.textContent?.trim() || '');
                });
            }

            const uniqueKeywords = Array.from(new Set([...keywords, ...nicheKeywords]));

            return {
                keywords: uniqueKeywords.slice(0, 15),
                topTopics: keywords.slice(0, 5),
                timestamp: new Date().toISOString()
            };
        } catch (error) {
            console.error('❌ Trend Sensing Failed:', error);
            return {
                keywords: [],
                topTopics: [],
                timestamp: new Date().toISOString()
            };
        } finally {
            await browser.close();
        }
    }

    private static async extractVideoTitles(page: Page, limit: number): Promise<string[]> {
        await page.waitForLoadState('domcontentloaded');
        await page.waitForTimeout(1500);

        const titles = await page.getByRole('link').evaluateAll((links, max) => {
            const results: string[] = [];

            for (const link of links) {
                const href = link.getAttribute('href') || '';
                if (!href.includes('/watch')) continue;

                const text = (link.getAttribute('title') || link.textContent || '').trim();
                if (!text || results.includes(text)) continue;

                results.push(text);
                if (results.length >= max) break;
            }

            return results;
        }, limit);

        if (titles.length > 0) {
            return titles;
        }

        return page.evaluate((max) => {
            const fallback = Array.from(document.querySelectorAll('#video-title')).slice(0, max);
            return fallback.map(t => t.textContent?.trim() || '').filter(Boolean);
        }, limit);
    }
}

// Simple CLI runner for testing
if (process.argv[1] === import.meta.url.replace('file:///', '')) {
    TrendSensor.getTrendingKeywords('AI Coding').then(console.log);
}

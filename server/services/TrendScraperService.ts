import { chromium } from 'playwright';
import { SysLogService } from './sysLogService';

export class TrendScraperService {
    /**
     * Scrapes YouTube search results for the given tags sorted by view count.
     * Extracts the top performing titles to be used as algorithmic DNA for Ask Studio.
     */
    public static async getTopTrendingTitles(tags: string[] = ['#InstantKarma', '#3DAnimation', '#Karen']): Promise<string[]> {
        SysLogService.info(`[TrendScraper] Initiating stealth scrape for tags: ${tags.join(', ')}`);
        const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
        const context = await browser.newContext({ locale: 'en-US' });
        const page = await context.newPage();

        const viralTitles: string[] = [];

        try {
            for (const tag of tags) {
                SysLogService.info(`[TrendScraper] Searching YouTube for global max-viewed videos under: ${tag}`);
                const query = encodeURIComponent(tag);
                // sp=CAM%253D = Sort by View Count
                await page.goto(`https://www.youtube.com/results?search_query=${query}&sp=CAM%253D`, {
                    waitUntil: 'domcontentloaded',
                    timeout: 15000
                });

                // Wait for the video results to render
                await page.waitForTimeout(3000);

                const titles = await page.evaluate(() => {
                    const elements = Array.from(document.querySelectorAll('a#video-title'));
                    const results: string[] = [];
                    // Extract the top 2 undisputed viral titles for each hashtag
                    for (let i = 0; i < Math.min(2, elements.length); i++) {
                        const text = elements[i].getAttribute('title') || elements[i].textContent || '';
                        if (text.trim()) {
                            results.push(text.trim());
                        }
                    }
                    return results;
                });

                viralTitles.push(...titles);
            }
        } catch (error: any) {
            SysLogService.error(`[TrendScraper] ❌ Scrape intercepted or failed: ${error.message}`);
        } finally {
            await browser.close();
            SysLogService.info(`[TrendScraper] 🏁 Browser context destroyed.`);
        }

        // Clean, deduplicate, and filter out extremely short/broken titles
        const uniqueTitles = [...new Set(viralTitles)].filter(t => t.length > 15);
        SysLogService.info(`[TrendScraper] ✅ Successfully harvested ${uniqueTitles.length} viral titles.`);
        return uniqueTitles;
    }
}

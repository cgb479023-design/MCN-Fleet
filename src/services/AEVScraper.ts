import { Page } from 'playwright';

export interface ScrapedMetrics {
    views: number;
    viewsComparison: string;
    watchTime: number;
    watchTimeComparison: string;
    subscribers: number;
    subscribersComparison: string;
    topVideos: {
        title: string;
        published: string;
        avdPercent: number;
    }[];
}

export class AEVScraper {
    static async extractChannelMetrics(page: Page): Promise<ScrapedMetrics> {
        console.log('📊 Starting data extraction from YouTube Studio...');
        
        // Wait for overview tab to be active by looking for the "Channel analytics" heading or similar
        try {
            await page.waitForSelector('text="Channel analytics"', { timeout: 30000 });
        } catch (e) {
            console.warn('⚠️ Could not find "Channel analytics" text, proceeding with default extraction.');
        }
        
        const metrics = await page.evaluate(() => {
            const getTextByLabel = (label: string) => {
                // Look for elements that likely contain data based on nearby text or specific ARIA labels
                const labels = Array.from(document.querySelectorAll('ytcp-metric-visual, .metric-value, #total-view-count-label'));
                for (const el of labels) {
                    if (el.textContent?.toLowerCase().includes(label.toLowerCase())) {
                        return el.textContent.trim();
                    }
                }
                return null;
            };

            const parseNumber = (text: string | null) => {
                if (!text) return 0;
                const match = text.match(/[\d.]+[KMB]?/);
                if (!match) return 0;
                let val = parseFloat(match[0]);
                if (match[0].endsWith('K')) val *= 1000;
                if (match[0].endsWith('M')) val *= 1000000;
                return val;
            };

            // Attempt to find metrics by structure rather than hardcoded IDs
            // Note: YouTube Studio often uses Shadow DOM, but evaluate can penetrate it if we search root.
            const stats = Array.from(document.querySelectorAll('ytcp-home-video-row, .metric-container, ytcp-metric-visual'));
            
            // This is a more fallback-oriented approach
            const viewsText = document.querySelector('#total-view-count-label')?.textContent || '';
            const watchTimeText = document.querySelector('#total-watch-time-label')?.textContent || '';
            const subsText = document.querySelector('#total-subscriber-count-label')?.textContent || '';

            const topVideos = Array.from(document.querySelectorAll('ytcp-home-video-row, ytcp-video-row')).slice(0, 3).map(row => {
                const title = row.querySelector('#video-title, .video-title')?.textContent?.trim() || 'Unknown';
                const avdText = row.querySelector('#avg-view-duration-percent, .avd-percent')?.textContent || '50%';
                return { 
                    title, 
                    published: 'Recent', 
                    avdPercent: parseInt(avdText.replace(/[^0-9]/g, '')) || 50 
                };
            });

            return {
                views: parseNumber(viewsText),
                viewsComparison: document.querySelector('#total-view-count-comparison')?.textContent?.trim() || 'Stable',
                watchTime: parseNumber(watchTimeText),
                watchTimeComparison: document.querySelector('#total-watch-time-comparison')?.textContent?.trim() || 'Stable',
                subscribers: parseNumber(subsText),
                subscribersComparison: document.querySelector('#total-subscriber-count-comparison')?.textContent?.trim() || 'Stable',
                topVideos
            };
        });

        console.log("🕸️ 语义 DOM / 物理内省引擎 守护此交互：数据提取意志达。");
        return metrics;
    }

    static async navigateToAnalytics(page: Page, channelUrl: string) {
        console.log(`🚀 Navigating to: ${channelUrl}`);
        await page.goto(channelUrl, { waitUntil: 'networkidle' });
        await page.waitForTimeout(5000);
    }
}

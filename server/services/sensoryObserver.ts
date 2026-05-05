import { chromium } from 'playwright';
import { SysLogService } from './sysLogService';

export interface Telemetry {
  viewCount: number;
  commentCount: number;
  likeCount: number;
  videoDurationSeconds: number;
  realApv: number;
  timestamp: number;
  source?: 'PUBLIC_WATCH_PAGE' | 'STUDIO_ANALYTICS' | 'STUDIO_ASK_AI' | 'FALLBACK';
  retentionRate?: number;
  avdPercent?: number;
  first3sHold?: number;
  completionRate?: number;
  firstHourVelocity?: number;
  shortsFeedShare?: number;
  rewatchRatio?: number;
  studioMetricConfidence?: number;
}

export class SensoryObserver {
  /**
   * Physical telemetry scrape for public YouTube performance proxies.
   */
  public async observe(videoUrl: string): Promise<Telemetry> {
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();

    try {
      SysLogService.info(`[Sensory] Observing public performance signal: ${videoUrl}`);
      await page.goto(videoUrl, { waitUntil: 'commit', timeout: 45000 });
      await page.locator('body').waitFor({ state: 'attached', timeout: 15000 }).catch(() => undefined);
      await page.waitForTimeout(3000);

      const viewText = await page.innerText('tp-yt-paper-tooltip#tooltip').catch(() => '0');
      const viewCount = parseInt(viewText.replace(/[^0-9]/g, '')) || 0;

      await page.evaluate(() => window.scrollBy(0, 600));
      const commentText = await page.innerText('ytd-comments-header-renderer #count span:first-child').catch(() => '0');
      const commentCount = parseInt(commentText.replace(/[^0-9]/g, '')) || 0;

      const likeLabel = await page.getAttribute('button[aria-label*="like"], button[title*="like"]', 'aria-label').catch(() => null);
      const likeCount = parseInt((likeLabel || '').replace(/[^0-9]/g, '')) || 0;

      const videoDurationSeconds = await page.evaluate(() => {
        const video = document.querySelector('video') as HTMLVideoElement | null;
        if (video && Number.isFinite(video.duration) && video.duration > 0) {
          return Math.round(video.duration);
        }

        const isoDuration = document.querySelector('meta[itemprop="duration"]')?.getAttribute('content') || '';
        const match = isoDuration.match(/PT(?:(\d+)M)?(?:(\d+)S)?/i);
        if (!match) return 0;

        const minutes = parseInt(match[1] || '0', 10);
        const seconds = parseInt(match[2] || '0', 10);
        return (minutes * 60) + seconds;
      }).catch(() => 0);

      const realApv = SensoryObserver.computePublicApv(viewCount, commentCount, likeCount);

      SysLogService.info(
        `[Sensory] Observation complete. Views: ${viewCount}, Likes: ${likeCount}, Comments: ${commentCount}, Real APV: ${realApv.toFixed(2)}`
      );

      return {
        viewCount,
        commentCount,
        likeCount,
        videoDurationSeconds,
        realApv,
        timestamp: Date.now(),
        source: 'PUBLIC_WATCH_PAGE'
      };
    } catch (error: any) {
      SysLogService.error('[Sensory] Observation failed.', { error: error.message });
      return {
        viewCount: 0,
        commentCount: 0,
        likeCount: 0,
        videoDurationSeconds: 0,
        realApv: 0,
        timestamp: Date.now(),
        source: 'FALLBACK'
      };
    } finally {
      await browser.close();
    }
  }

  public static computePublicApv(viewCount: number, commentCount: number, likeCount: number): number {
    if (!Number.isFinite(viewCount) || viewCount <= 0) return 0;
    return (viewCount / 1000) + (Math.max(0, commentCount) / 10) + (Math.max(0, likeCount) / 200);
  }
}

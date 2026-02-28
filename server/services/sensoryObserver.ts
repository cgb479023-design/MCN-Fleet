import { chromium, Browser } from 'playwright';
import { SysLogService } from './sysLogService';

export interface Telemetry {
  viewCount: number;
  commentCount: number;
  realApv: number;
}

export class SensoryObserver {
  /**
   * 物理感知：抓取视频真实表现并转化为 APV 评分
   */
  public async observe(videoUrl: string): Promise<Telemetry> {
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();

    try {
      SysLogService.info(`[Sensory] 正在感知目标意志表现: ${videoUrl}`);
      await page.goto(videoUrl, { waitUntil: 'networkidle' });

      // 抓取播放量 (YouTube 示例选择器)
      const viewText = await page.innerText('tp-yt-paper-tooltip#tooltip').catch(() => '0');
      const viewCount = parseInt(viewText.replace(/[^0-9]/g, '')) || 0;

      // 抓取评论数
      await page.evaluate(() => window.scrollBy(0, 600)); // 滚动以加载评论区
      const commentText = await page.innerText('ytd-comments-header-renderer #count span:first-child').catch(() => '0');
      const commentCount = parseInt(commentText.replace(/[^0-9]/g, '')) || 0;

      // 计算真实 APV (算法公式: Views/1000 + Comments/10)
      const realApv = (viewCount / 1000) + (commentCount / 10);

      SysLogService.info(`[Sensory] 感知完成。Views: ${viewCount}, Comments: ${commentCount}, Real APV: ${realApv.toFixed(2)}`);

      return { viewCount, commentCount, realApv };
    } catch (error: any) {
      SysLogService.error('[Sensory] 感知中断，无法连接真实世界。', { error: error.message });
      return { viewCount: 0, commentCount: 0, realApv: 1.0 }; // Fallback to baseline
    } finally {
      await browser.close();
    }
  }
}

import { Page } from 'playwright';
import { AskStudioAgent } from '../services/askStudioAgent';
import { SysLogService } from '../services/sysLogService';

export class AutoRepair {
  private agent = new AskStudioAgent();

  /**
   * 自愈逻辑：分析 DOM 并重新定位失效的 CSS 选择器
   */
  public async repairSelector(page: Page, failedSelector: string, purpose: string): Promise<string> {
    SysLogService.warn(`[AutoRepair] 检测到物理碰撞！选择器失效: ${failedSelector} (${purpose})`);

    // 1. 抓取当前页面 DOM 快照 (简化版)
    const domSnapshot = await page.evaluate(() => {
      return document.body.innerHTML.substring(0, 5000); // 截取前 5000 字符用于分析
    });

    // 2. 调用 AskStudio 意志进行代码审计
    const prompt = `
      YouTube 页面更新了。原来的 ${purpose} 选择器 "${failedSelector}" 已失效。
      请根据以下 HTML 片段，返回一个新的、最稳健的 CSS 选择器。
      只返回选择器字符串，不要任何解释。
      HTML: ${domSnapshot}
    `;

    try {
      const response = await this.agent.executePrompt(prompt);
      const newSelector = response.trim();
      SysLogService.info(`[AutoRepair] 逻辑自愈成功！新选择器: ${newSelector}`);
      return newSelector;
    } catch (error) {
      SysLogService.error('[AutoRepair] 自愈失败，无法分析 DOM。');
      return failedSelector; // 无法修复则返回原值，等待重试
    }
  }
}

import { Page } from 'playwright';
import { SysLogService } from './sysLogService';

/**
 * HumanJitter Service V1.0
 * Provides randomized behavioral patterns to bypass anti-automation detection.
 */
export class HumanJitter {
    /**
     * Standard randomized delay.
     */
    static async randomDelay(minMs: number = 1000, maxMs: number = 3000): Promise<void> {
        const delay = Math.floor(Math.random() * (maxMs - minMs + 1) + minMs);
        return new Promise(resolve => setTimeout(resolve, delay));
    }

    /**
     * Simulates natural mouse movement towards a target element.
     */
    static async jitterMouse(page: Page, selector: string): Promise<void> {
        try {
            const handle = await page.$(selector);
            if (!handle) return;
            const box = await handle.boundingBox();
            if (!box) return;

            const targetX = box.x + box.width / 2;
            const targetY = box.y + box.height / 2;

            // Move mouse to a random spot near the target first
            await page.mouse.move(
                targetX + (Math.random() - 0.5) * 50,
                targetY + (Math.random() - 0.5) * 50,
                { steps: 5 }
            );
            await this.randomDelay(200, 500);
            
            // Precise move to target
            await page.mouse.move(targetX, targetY, { steps: 5 });
        } catch (e: any) {
            SysLogService.warn(`[HumanJitter] Mouse jitter failed: ${e.message}`);
        }
    }

    /**
     * Simulates a natural user scroll pattern.
     */
    static async jitterScroll(page: Page, targetY: number = 500): Promise<void> {
        try {
            let currentY = 0;
            const step = 80;
            while (currentY < targetY) {
                const delta = step + (Math.random() - 0.5) * 30;
                await page.mouse.wheel(0, delta);
                currentY += delta;
                await this.randomDelay(100, 300);
            }
        } catch (e: any) {
            SysLogService.warn(`[HumanJitter] Scroll jitter failed: ${e.message}`);
        }
    }

    /**
     * Natural typing with occasional "mistakes" and variable rhythm.
     */
    static async jitterType(page: Page, text: string, selector?: string): Promise<void> {
        if (selector) {
            await page.focus(selector);
        }
        for (const char of text) {
            await page.keyboard.type(char);
            // Variable rhythm
            await this.randomDelay(50, 200);
            
            // Occasional pause
            if (Math.random() > 0.95) {
                await this.randomDelay(500, 1500);
            }
        }
    }
}

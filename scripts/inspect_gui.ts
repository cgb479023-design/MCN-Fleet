import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

/**
 * 📸 自动 GUI 导航巡检与截图引擎 (inspect_gui.ts)
 * 
 * 功能：
 * 1. 启动无头浏览器，访问 http://127.0.0.1:3001
 * 2. 自动模拟点击右上角导航按钮 [FLEET] / [PLAN] / [OPS]
 * 3. 截取完整渲染画面，直接保存至 Artifact 文件夹以供用户全局监视！
 */

async function main() {
    console.log('🤖 MCN Fleet GUI Inspector online...');
    
    const artifactDir = path.join('C:', 'Users', 'cgb2026', '.gemini', 'antigravity', 'brain', 'fe646540-95f7-45b9-b9f0-d2b268c56191');
    if (!fs.existsSync(artifactDir)) {
        fs.mkdirSync(artifactDir, { recursive: true });
    }

    const browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });

    const context = await browser.newContext({
        viewport: { width: 1440, height: 900 }
    });

    const page = await context.newPage();
    const url = 'http://127.0.0.1:3001';

    try {
        console.log(`🎯 Accessing local GUI: ${url}...`);
        await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
        await page.waitForTimeout(4000); // 额外等待 React 渲染和 WebSocket 连接激活

        // 1. 巡检 FLEET 页面并截图
        console.log('🚀 Navigating to [FLEET] tab...');
        await page.click('[data-testid="nav-fleet"]');
        await page.waitForTimeout(3000); // 等待拓扑谱系图展开
        const fleetPath = path.join(artifactDir, 'gui_fleet.png');
        await page.screenshot({ path: fleetPath, fullPage: true });
        console.log(`  📸 Saved [FLEET] screenshot -> ${fleetPath}`);

        // 2. 巡检 PLAN 页面并截图
        console.log('🚀 Navigating to [PLAN] tab...');
        await page.click('[data-testid="nav-plan"]');
        await page.waitForTimeout(2000);
        const planPath = path.join(artifactDir, 'gui_plan.png');
        await page.screenshot({ path: planPath, fullPage: true });
        console.log(`  📸 Saved [PLAN] screenshot -> ${planPath}`);

        // 3. 巡检 OPS 页面并截图
        console.log('🚀 Navigating to [OPS] tab...');
        await page.click('[data-testid="nav-ops"]');
        await page.waitForTimeout(2000);
        const opsPath = path.join(artifactDir, 'gui_ops.png');
        await page.screenshot({ path: opsPath, fullPage: true });
        console.log(`  📸 Saved [OPS] screenshot -> ${opsPath}`);

        console.log('\n============================================================');
        console.log('🎉 GUI Automatic inspection completed successfully!');
        console.log('============================================================');

    } catch (e: any) {
        console.error(`❌ Inspection failed: ${e.message}`);
    } finally {
        await browser.close();
    }
}

main().catch(err => {
    console.error('Fatal Error:', err);
    process.exit(1);
});

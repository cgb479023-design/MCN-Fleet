/**
 * 最简单的浏览器测试
 */

import { chromium } from 'playwright';
import fs from 'fs';

async function test() {
  console.log('🧪 简单浏览器测试...\n');
  
  try {
    console.log('1. 启动 Edge...');
    const browser = await chromium.launch({
      headless: false,
      executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      args: ['--no-sandbox']
    });
    console.log('   ✅ 启动成功');
    
    console.log('2. 创建页面...');
    const page = await browser.newPage();
    console.log('   ✅ 页面创建成功');
    
    console.log('3. 导航到 baidu.com...');
    await page.goto('https://www.baidu.com', { waitUntil: 'domcontentloaded', timeout: 10000 });
    console.log('   ✅ 导航成功');
    console.log(`   当前 URL: ${page.url()}`);
    
    console.log('4. 截图...');
    await page.screenshot({ path: 'g:\\MCN Fleet\\simple_test.png' });
    console.log('   ✅ 截图保存: simple_test.png');
    
    console.log('\n🎉 测试通过！');
    await browser.close();
    
  } catch (error: any) {
    console.error('\n❌ 失败:', error.message);
  }
}

test();

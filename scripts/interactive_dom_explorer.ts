/**
 * MatrixUploader 交互式 DOM 探索
 * 启动浏览器并保持打开，等待用户手动操作后抓取 DOM
 */

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

async function interactiveDomExplorer() {
  console.log('🔍 MatrixUploader 交互式 DOM 探索启动...\n');
  console.log('📋 操作步骤:');
  console.log('   1. 浏览器会自动打开 YouTube Studio');
  console.log('   2. 请手动点击 "Create" → "Upload videos"');
  console.log('   3. 等待上传对话框出现');
  console.log('   4. 按回车键，我会抓取 DOM 结构\n');
  
  const cookiesPath = path.join(process.cwd(), '.playwright-fleet', 'cookies.json');
  const cookies = JSON.parse(fs.readFileSync(cookiesPath, 'utf-8'));
  
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  const userDataDir = path.join(process.cwd(), '.playwright-fleet', 'interactive_session');
  
  if (fs.existsSync(userDataDir)) {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
  
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    executablePath: edgePath,
    viewport: { width: 1920, height: 1080 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    args: ['--disable-blink-features=AutomationControlled', '--no-sandbox']
  });
  
  await context.addCookies(cookies);
  const page = await context.newPage();
  
  // 导航到 YouTube Studio
  console.log('🌐 正在打开 YouTube Studio...');
  await page.goto('https://studio.youtube.com/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  
  // 处理兼容性警告
  try {
    await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('a, button, span, div'));
      for (const el of links) {
        if (el.textContent?.includes('SKIP TO YOUTUBE STUDIO')) {
          (el as HTMLElement).click();
          return true;
        }
      }
      return false;
    });
    await page.waitForTimeout(2000);
    console.log('✅ 已处理浏览器兼容性警告');
  } catch {}
  
  console.log('\n🎯 现在请在浏览器中手动操作:');
  console.log('   1. 点击右上角 "Create" 按钮');
  console.log('   2. 点击 "Upload videos"');
  console.log('   3. 等待上传对话框完全显示');
  console.log('   4. 操作完成后，在此终端按回车键...\n');
  
  // 等待用户按回车
  await new Promise<void>((resolve) => {
    process.stdin.once('data', () => resolve());
  });
  
  console.log('\n 开始抓取 DOM 结构...\n');
  
  // 抓取关键信息
  const domInfo = await page.evaluate(() => {
    // 1. 查找文件输入框
    const fileInputs = Array.from(document.querySelectorAll('input[type="file"]'));
    
    // 2. 查找上传对话框
    const uploadDialog = document.querySelector('ytcp-uploads-dialog');
    
    // 3. 查找所有按钮
    const buttons = Array.from(document.querySelectorAll('button'));
    const createButton = buttons.find(b => b.textContent?.toLowerCase().includes('create'));
    const uploadButton = buttons.find(b => b.textContent?.toLowerCase().includes('upload'));
    
    // 4. 查找所有链接
    const links = Array.from(document.querySelectorAll('a'));
    
    // 5. 查找所有 tp-yt-paper-item
    const paperItems = Array.from(document.querySelectorAll('tp-yt-paper-item'));
    
    // 6. 当前 URL
    const currentUrl = window.location.href;
    
    // 7. 页面标题
    const pageTitle = document.title;
    
    return {
      currentUrl,
      pageTitle,
      fileInputs: fileInputs.map(input => ({
        tagName: input.tagName,
        id: input.id,
        className: input.className,
        attributes: Array.from(input.attributes).map(a => `${a.name}="${a.value}"`).join(' '),
        visible: (input as HTMLElement).offsetParent !== null,
        outerHTML: input.outerHTML.substring(0, 200)
      })),
      uploadDialog: uploadDialog ? {
        found: true,
        tagName: uploadDialog.tagName,
        visible: (uploadDialog as HTMLElement).offsetParent !== null,
        childCount: uploadDialog.children.length
      } : { found: false },
      createButton: createButton ? {
        found: true,
        text: createButton.textContent?.trim(),
        id: createButton.id,
        tagName: createButton.tagName,
        selector: createButton.id ? `#${createButton.id}` : `button:has-text("${createButton.textContent?.trim().substring(0, 20)}")`
      } : { found: false },
      uploadButton: uploadButton ? {
        found: true,
        text: uploadButton.textContent?.trim(),
        id: uploadButton.id,
        tagName: uploadButton.tagName
      } : { found: false },
      paperItems: paperItems.slice(0, 10).map(item => ({
        text: item.textContent?.trim().substring(0, 50),
        tagName: item.tagName,
        id: item.id
      }))
    };
  });
  
  console.log('=' .repeat(60));
  console.log('📊 DOM 结构分析结果');
  console.log('='.repeat(60));
  
  console.log(`\n🌐 当前 URL: ${domInfo.currentUrl}`);
  console.log(`📄 页面标题: ${domInfo.pageTitle}`);
  
  console.log(`\n📁 文件输入框 (${domInfo.fileInputs.length} 个):`);
  domInfo.fileInputs.forEach((input: any, i: number) => {
    console.log(`   [${i}] ${input.outerHTML}`);
    console.log(`       可见: ${input.visible}`);
  });
  
  console.log(`\n📤 上传对话框: ${domInfo.uploadDialog.found ? '✅ 找到' : '❌ 未找到'}`);
  if (domInfo.uploadDialog.found) {
    console.log(`   标签: ${domInfo.uploadDialog.tagName}`);
    console.log(`   可见: ${domInfo.uploadDialog.visible}`);
    console.log(`   子元素: ${domInfo.uploadDialog.childCount}`);
  }
  
  console.log(`\n🎨 Create 按钮: ${domInfo.createButton.found ? '✅ 找到' : '❌ 未找到'}`);
  if (domInfo.createButton.found) {
    console.log(`   文本: ${domInfo.createButton.text}`);
    console.log(`   ID: ${domInfo.createButton.id}`);
    console.log(`   选择器: ${domInfo.createButton.selector}`);
  }
  
  console.log(`\n📋 Paper Items (前 10 个):`);
  domInfo.paperItems.forEach((item: any, i: number) => {
    console.log(`   [${i}] ${item.text} (id=${item.id})`);
  });
  
  // 保存完整 DOM 快照
  const domSnapshotPath = path.join(process.cwd(), 'graphify-out', 'upload_dialog_dom_snapshot.json');
  fs.writeFileSync(domSnapshotPath, JSON.stringify(domInfo, null, 2));
  console.log(`\n📄 完整 DOM 快照: ${domSnapshotPath}`);
  
  // 截图
  const screenshotPath = path.join(process.cwd(), 'matrix_verify_interactive_dom.png');
  await page.screenshot({ path: screenshotPath, fullPage: false });
  console.log(`📸 当前页面截图: ${screenshotPath}`);
  
  // 生成可用的选择器建议
  console.log('\n' + '='.repeat(60));
  console.log('💡 建议的 MatrixUploader 选择器更新');
  console.log('='.repeat(60));
  
  if (domInfo.fileInputs.length > 0) {
    const firstInput = domInfo.fileInputs[0];
    console.log('\n✅ 文件输入框选择器:');
    if (firstInput.id) {
      console.log(`   #${firstInput.id}`);
    }
    console.log(`   input[type="file"]`);
    if (firstInput.className) {
      console.log(`   input.${firstInput.className.split(' ')[0]}`);
    }
  } else {
    console.log('\n⚠️  未找到文件输入框，可能需要:');
    console.log('   1. 等待上传对话框完全加载');
    console.log('   2. 点击 "Select Files" 按钮');
    console.log('   3. 检查是否有 Shadow DOM 封装');
  }
  
  if (domInfo.createButton.found) {
    console.log(`\n✅ Create 按钮选择器: ${domInfo.createButton.selector}`);
  }
  
  console.log('\n' + '='.repeat(60));
  console.log('🎉 DOM 探索完成！');
  console.log('='.repeat(60));
  console.log('\n请检查上方输出的 DOM 结构信息');
  console.log('我可以根据这些信息更新自动化脚本\n');
  
  // 保持浏览器打开
  console.log('🌐 浏览器保持打开状态...');
  console.log('   关闭浏览器窗口即可结束脚本\n');
  
  // 等待浏览器关闭
  await new Promise<void>((resolve) => {
    context.on('close', () => resolve());
  });
}

interactiveDomExplorer().catch(console.error);

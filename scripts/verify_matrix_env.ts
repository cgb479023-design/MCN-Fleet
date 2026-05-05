/**
 * MatrixUploader 环境验证脚本
 * 自动检查所有依赖和配置是否就绪
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const checks: { name: string; status: 'PASS' | 'FAIL' | 'WARN'; message: string }[] = [];

function check(name: string, fn: () => { status: 'PASS' | 'FAIL' | 'WARN'; message: string }) {
  try {
    const result = fn();
    checks.push({ name, ...result });
    const icon = result.status === 'PASS' ? '✅' : result.status === 'WARN' ? '⚠️' : '❌';
    console.log(`${icon} ${name}: ${result.message}`);
  } catch (err: any) {
    checks.push({ name, status: 'FAIL', message: err.message });
    console.log(`❌ ${name}: ${err.message}`);
  }
}

console.log('🔍 MatrixUploader 环境验证启动...\n');

// 1. 检查 .env 文件
check('环境变量文件 (.env)', () => {
  const envPath = path.join(process.cwd(), '.env');
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf-8');
    const hasHeadless = envContent.includes('HEADLESS');
    const hasE2E = envContent.includes('E2E_');
    return {
      status: hasHeadless ? 'PASS' : 'WARN',
      message: hasHeadless
        ? `已存在，包含 ${hasE2E ? 'E2E 配置' : '缺少 E2E 配置'}`
        : '已存在但缺少关键配置'
    };
  }
  return { status: 'WARN', message: '不存在，将使用默认值' };
});

// 2. 检查测试视频
check('测试视频文件', () => {
  const videos = [
    'assets/real_video.mp4',
    'assets/dummy_vids_export.mp4',
    'workspace/apex_asset.mp4'
  ];
  const existing = videos.filter(v => fs.existsSync(path.join(process.cwd(), v)));
  if (existing.length === 0) {
    return { status: 'FAIL', message: '未找到任何测试视频' };
  }
  return { status: 'PASS', message: `找到 ${existing.length} 个视频: ${existing.join(', ')}` };
});

// 3. 检查 node_modules
check('项目依赖 (node_modules)', () => {
  const nodeModulesPath = path.join(process.cwd(), 'node_modules');
  if (fs.existsSync(nodeModulesPath)) {
    const stats = fs.statSync(nodeModulesPath);
    return { status: 'PASS', message: `已安装，大小: ${(stats.size / 1024 / 1024).toFixed(0)}MB` };
  }
  return { status: 'FAIL', message: '未安装，请运行: npm install' };
});

// 4. 检查 Playwright
check('Playwright 安装', () => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf-8'));
    const hasPlaywright = pkg.dependencies?.playwright || pkg.devDependencies?.playwright;
    if (hasPlaywright) {
      return { status: 'PASS', message: `Playwright ${hasPlaywright} 已声明` };
    }
    return { status: 'FAIL', message: 'Playwright 未在 package.json 中声明' };
  } catch {
    return { status: 'FAIL', message: '检查失败' };
  }
});

// 5. 检查 Playwright 浏览器
check('Playwright 浏览器', () => {
  const browsersPath = path.join(process.cwd(), '.playwright-browsers');
  const edgePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

  if (fs.existsSync(edgePath)) {
    return { status: 'PASS', message: `使用系统 Edge: ${edgePath}` };
  }

  if (fs.existsSync(browsersPath)) {
    const browsers = fs.readdirSync(browsersPath);
    return { status: 'PASS', message: `已安装: ${browsers.join(', ')}` };
  }

  return { status: 'WARN', message: '未找到浏览器，将尝试使用系统 Edge/Chrome' };
});

// 6. 检查 profile 目录
check('Fleet Profile 目录', () => {
  const profilePath = path.join(process.cwd(), '.playwright-fleet');
  if (fs.existsSync(profilePath)) {
    const profiles = fs.readdirSync(profilePath).filter(f => f.startsWith('profile_'));
    return { status: 'PASS', message: `存在 ${profiles.length} 个 profile` };
  }
  return { status: 'WARN', message: '不存在，首次运行时会自动创建' };
});

// 7. 检查关键源文件
check('MatrixUploader 源文件', () => {
  const matrixPath = path.join(process.cwd(), 'server/matrix/MatrixUploader.ts');
  if (fs.existsSync(matrixPath)) {
    const content = fs.readFileSync(matrixPath, 'utf-8');
    const lines = content.split('\n').length;
    return { status: 'PASS', message: `存在，${lines} 行代码` };
  }
  return { status: 'FAIL', message: '源文件缺失' };
});

// 8. 检查 AutoRepair
check('AutoRepair 自愈模块', () => {
  const repairPath = path.join(process.cwd(), 'server/matrix/AutoRepair.ts');
  if (fs.existsSync(repairPath)) {
    return { status: 'PASS', message: '已实现' };
  }
  return { status: 'WARN', message: '未找到，自愈功能将不可用' };
});

// 9. 检查 ProxyPool
check('ProxyPool 代理池', () => {
  const poolPath = path.join(process.cwd(), 'server/matrix/ProxyPool.ts');
  if (fs.existsSync(poolPath)) {
    return { status: 'PASS', message: '已实现' };
  }
  return { status: 'WARN', message: '未找到，将使用 TUN 模式' };
});

// 10. 检查 SysLogService
check('SysLogService 日志服务', () => {
  try {
    const logPath = path.join(process.cwd(), 'server/services/sysLogService.ts');
    if (fs.existsSync(logPath)) {
      return { status: 'PASS', message: '已实现' };
    }
    return { status: 'FAIL', message: '未找到' };
  } catch {
    return { status: 'FAIL', message: '检查失败' };
  }
});

// 汇总报告
console.log('\n' + '='.repeat(60));
console.log('📊 验证汇总');
console.log('='.repeat(60));

const passCount = checks.filter(c => c.status === 'PASS').length;
const warnCount = checks.filter(c => c.status === 'WARN').length;
const failCount = checks.filter(c => c.status === 'FAIL').length;

console.log(`✅ 通过: ${passCount}`);
console.log(`⚠️  警告: ${warnCount}`);
console.log(`❌ 失败: ${failCount}`);
console.log('');

if (failCount === 0 && warnCount === 0) {
  console.log('🎉 所有检查通过！可以开始完整验证。');
  console.log('\n下一步命令:');
  console.log('  npx tsx scripts/verify_browser_launch.ts');
} else if (failCount === 0) {
  console.log('⚠️  存在警告，但仍可继续验证。');
  console.log('\n建议先处理警告项，然后运行:');
  console.log('  npx tsx scripts/verify_browser_launch.ts');
} else {
  console.log('❌ 存在关键失败项，请先修复后再运行验证。');
  console.log('\n失败项:');
  checks.filter(c => c.status === 'FAIL').forEach(c => {
    console.log(`  - ${c.name}: ${c.message}`);
  });
}

// 输出 JSON 报告
const reportPath = path.join(process.cwd(), 'graphify-out', 'MATRIX_ENV_CHECK_RESULT.json');
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify({
  timestamp: new Date().toISOString(),
  checks,
  summary: { pass: passCount, warn: warnCount, fail: failCount }
}, null, 2));

console.log(`\n📄 详细报告: ${reportPath}`);

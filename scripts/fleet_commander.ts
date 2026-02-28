import { spawn } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';

/**
 * 🦅 Fleet Commander (Terminal Unblocker)
 * 
 * 核心进化补丁：解决 AI 执行器 (run_command) 吞没 Playwright 实时输出和卡死的问题。
 * 原理：
 * 1. 作为独立的父进程启动
 * 2. 以 stdio: 'inherit' 或 pipe 强制流式刷新子进程输出
 * 3. 截断死锁：设定全局强制超时，防止浏览器僵死导致 AI 进程无限挂起
 * 
 * 使用方式:
 * npx tsx scripts/fleet_commander.ts scripts/upload_short.ts
 */

const targetScript = process.argv[2];

if (!targetScript) {
    console.error('❌ 请提供要执行的脚本路径。例如: npx tsx scripts/fleet_commander.ts scripts/upload_short.ts');
    process.exit(1);
}

const scriptPath = path.resolve(process.cwd(), targetScript);

if (!fs.existsSync(scriptPath)) {
    console.error(`❌ 找不到目标脚本: ${scriptPath}`);
    process.exit(1);
}

console.log(`\n==================================================`);
console.log(`🦅 [Fleet Commander] 正在启动独立子进程执行: ${targetScript}`);
console.log(`==================================================\n`);

// Create child process with specific environmental flags to prevent buffering
const child = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tsx', scriptPath], {
    stdio: ['ignore', 'pipe', 'pipe'], // Pipe stdout and stderr to capture them manually
    env: {
        ...process.env,
        FORCE_COLOR: '1',      // Force color output
        NPM_CONFIG_COLOR: 'always'
    },
    windowsHide: false // Ensure we don't hide windows abruptly
});

// Force flush stdout to the AI executor
child.stdout.on('data', (data) => {
    process.stdout.write(data);
});

// Force flush stderr to the AI executor
child.stderr.on('data', (data) => {
    process.stderr.write(data);
});

child.on('error', (err) => {
    console.error(`\n❌ [Fleet Commander] 启动子进程失败: ${err.message}`);
});

child.on('close', (code) => {
    console.log(`\n==================================================`);
    console.log(`🦅 [Fleet Commander] 任务结束，退出码: ${code}`);
    console.log(`==================================================\n`);
    process.exit(code || 0);
});

// 全局防死锁机制 (Timeout): 15分钟强制终止
const MAX_EXECUTION_TIME = 15 * 60 * 1000;
setTimeout(() => {
    console.error(`\n💀 [Fleet Commander] 触发防死锁超时 (${MAX_EXECUTION_TIME / 1000}s)！正在强制终止子进程...`);
    child.kill('SIGKILL');
    process.exit(1);
}, MAX_EXECUTION_TIME);

import { execSync } from 'child_process';
import path from 'path';
import fs from 'fs';

/**
 * 🎬 横屏 CCTV 大合集视频自动编译引擎
 * 功能：
 * 1. 扫描 workspace/videos 里的高清 9:16 Shorts 冲突视频
 * 2. 自动运用 FFmpeg 高斯模糊（Gaussian Letterbox）滤镜将每一个竖屏视频转换为 16:9 横屏 (1080p)
 * 3. 自动将它们拼接（Concatenate）成一个超长的横屏大合集！
 */
async function main() {
    // 1. 定位 FFMPEG 引擎
    let ffmpegPath = '';
    try {
        const ffmpegModule = await import('@ffmpeg-installer/ffmpeg');
        ffmpegPath = ffmpegModule.default.path;
    } catch {
        // Fallback checks
        const localWin32 = path.join(process.cwd(), 'node_modules', '@ffmpeg-installer', 'win32-x64', 'ffmpeg.exe');
        if (fs.existsSync(localWin32)) {
            ffmpegPath = localWin32;
        } else {
            console.error('❌ 未找到 FFmpeg 可执行二进制文件。请确保 @ffmpeg-installer/win32-x64 安装已完成。');
            process.exit(1);
        }
    }
    console.log(`✅ 已定位 FFmpeg 物理引擎: ${ffmpegPath}`);

    const videosDir = path.join(process.cwd(), 'workspace', 'videos');
    const outputDir = path.join(process.cwd(), 'workspace', 'compilations');
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

    // 2. 扫描已有的优质视频素材
    console.log('\n🔍 正在扫描优质 9:16 短视频素材...');
    const files = fs.readdirSync(videosDir)
        .filter(f => f.startsWith('geminigen_PLAN_') && f.endsWith('.mp4'))
        .map(f => ({
            name: f,
            path: path.join(videosDir, f),
            stat: fs.statSync(path.join(videosDir, f))
        }))
        // 按最后修改时间倒序排列，优先使用最新渲染成功的视频！
        .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);

    console.log(`👉 找到 ${files.length} 个 CCTV 短视频素材。`);
    
    // 我们挑选最新的 8 个视频，每个约 8-9 秒，合并后约 70 秒，如果是更多可以调大数量。
    // 为了凑出极其 premium 的大合集，我们可以选取最新的 10-15 个。
    const targetCount = Math.min(files.length, 12);
    const selected = files.slice(0, targetCount);
    console.log(`🎬 已精选最新的 ${targetCount} 个爆款视频作为拼接源。`);

    const tempDir = path.join(process.cwd(), '.runtime', 'compilation-temp');
    if (fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true, force: true });
    fs.mkdirSync(tempDir, { recursive: true });

    const horizontalFiles: string[] = [];

    // 3. 将每一个竖屏视频转换为带“毛玻璃/高斯模糊两侧背景”的 16:9 横屏 1080p 视频！
    console.log('\n🖼️ [阶段 1] 正在进行 9:16 → 16:9 横屏毛玻璃转换...');
    for (let i = 0; i < selected.length; i++) {
        const item = selected[i];
        const outName = `h_${i}_${item.name}`;
        const outPath = path.join(tempDir, outName);
        
        console.log(`  ⏳ 转换 [${i + 1}/${selected.length}]: ${item.name}...`);
        
        // 💎 殿堂级毛玻璃 FFmpeg 复杂滤镜串：
        // 1. 将原视频高斯模糊 boxblur 并放大至 1920x1080 作为底层背景；
        // 2. 将原视频等比缩放至高度 1080 并贴在底层背景中央；
        // 3. 完美叠加并重新编码为 AAC 格式。
        const filterStr = `[0:v]scale=1920:1080:force_original_aspect_ratio=increase,boxblur=20[bg];[0:v]scale=-1:1080[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2[out]`;
        
        const cmd = `"${ffmpegPath}" -y -i "${item.path}" -filter_complex "${filterStr}" -map "[out]" -map 0:a? -c:v libx264 -pix_fmt yuv420p -c:a aac -b:a 192k "${outPath}"`;
        
        try {
            execSync(cmd, { stdio: 'ignore' });
            horizontalFiles.push(outPath);
            console.log(`    ✅ 转换成功 -> ${outName}`);
        } catch (e: any) {
            console.error(`    ❌ 转换失败: ${e.message}`);
        }
    }

    if (horizontalFiles.length === 0) {
        console.error('❌ 没有成功转换任何横屏视频，合并终止。');
        process.exit(1);
    }

    // 4. 完美拼接成超长大合集
    console.log('\n⛓️ [阶段 2] 正在合并横屏视频... ');
    const concatListPath = path.join(tempDir, 'concat_list.txt');
    const listContent = horizontalFiles.map(f => `file '${f.replace(/\\/g, '/')}'`).join('\n');
    fs.writeFileSync(concatListPath, listContent, 'utf-8');

    const finalOutPath = path.join(outputDir, `AI_vs_Humans_Ultimate_CCTV_Compilation_${Date.now()}.mp4`);
    
    // 利用 concat 协议极速无损合并
    const concatCmd = `"${ffmpegPath}" -y -f concat -safe 0 -i "${concatListPath}" -c copy "${finalOutPath}"`;
    
    try {
        execSync(concatCmd, { stdio: 'ignore' });
        const sizeMB = (fs.statSync(finalOutPath).size / 1024 / 1024).toFixed(1);
        console.log('\n========================================');
        console.log('🎉 横屏 CCTV 大合集视频自动编译成功！');
        console.log(`📁 存放路径: ${finalOutPath}`);
        console.log(`📦 视频大小: ${sizeMB} MB`);
        console.log('========================================');
    } catch (e: any) {
        console.error(`❌ 合并失败: ${e.message}`);
    }

    // 清理缓存
    fs.rmSync(tempDir, { recursive: true, force: true });
}

main().catch(err => {
    console.error('Fatal Error:', err);
    process.exit(1);
});

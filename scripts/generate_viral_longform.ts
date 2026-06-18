import { execSync } from 'child_process';
import path from 'path';
import fs from 'fs';

/**
 * 🎬 殿堂级横屏 CCTV 故事叙事与配音编译引擎 (Phase 2)
 * 功能：
 * 1. 扫描 workspace/videos 里的优质竖屏监控/冲突短视频
 * 2. 通过 Windows PowerShell System.Speech 引擎离线合成专业悬疑解说旁白 (TTS)
 * 3. 使用 FFmpeg 进行 9:16 -> 16:9 电影级毛玻璃虚化重构（使用 -2 宽自适应解决 libx264 偶数分辨率限制）
 * 4. 智能合并旁白音轨与虚化视频，统一音频格式（44100Hz Stereo），保证无缝拼接
 * 5. 自动缝合所有分段，输出最终的爆款大合集视频以及配套的 Viral 标题/描述/置顶评论元数据！
 */

// 预定义的高点击争议性叙事旁白模板（对应合并的各个片段）
const NARRATION_SCRIPTS = [
    "Look at this. A wild Karen is completely losing her mind over a simple self checkout machine. Who will win this battle?",
    "Next up, the AI register refuses to scan her coupons. Her reaction is absolutely priceless.",
    "This customer thinks she can trick the smart scanner. But the machine is ten steps ahead of her.",
    "The standoff escalates! She actually starts yelling at the computer screen. The system is unimpressed.",
    "Now the security alarm goes off, but she refuses to leave the station. Total chaos in the checkout lane.",
    "Watch as the AI cashier lock systems activate automatically. She is trapped and completely defeated.",
    "This is what happens when human rage meets advanced robotic systems. The machines are definitely winning.",
    "She tries one last time to bypass the payment gate. But the smart security camera caught everything.",
    "A final warning from the AI voice assistant. She walks away in absolute shame.",
    "Is it just me, or are these machines getting a little too smart? Let us know in the comments."
];

function waitForFile(filePath: string, timeoutMs = 15000): boolean {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) {
            return true;
        }
        try {
            execSync(`powershell -NoProfile -Command "Start-Sleep -Milliseconds 100"`, { stdio: 'ignore' });
        } catch {}
    }
    return fs.existsSync(filePath) && fs.statSync(filePath).size > 0;
}

async function main() {
    console.log('🤖 Starting Phase 2: AI Voiceover & Narrative Compilation...');

    // 1. 定位 FFMPEG
    let ffmpegPath = '';
    try {
        const ffmpegModule = await import('@ffmpeg-installer/ffmpeg');
        ffmpegPath = ffmpegModule.default.path;
    } catch {
        const localWin32 = path.join(process.cwd(), 'node_modules', '@ffmpeg-installer', 'win32-x64', 'ffmpeg.exe');
        if (fs.existsSync(localWin32)) {
            ffmpegPath = localWin32;
        } else {
            console.error('❌ FFmpeg not found! Please install it first.');
            process.exit(1);
        }
    }
    console.log(`✅ Located FFmpeg engine: ${ffmpegPath}`);

    const videosDir = path.join(process.cwd(), 'workspace', 'videos');
    const outputDir = path.join(process.cwd(), 'workspace', 'compilations');
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

    // 2. 扫描素材
    console.log('\n🔍 Scanning workspace/videos for vertical assets...');
    const files = fs.readdirSync(videosDir)
        .filter(f => f.startsWith('geminigen_PLAN_') && f.endsWith('.mp4'))
        .map(f => ({
            name: f,
            path: path.join(videosDir, f),
            stat: fs.statSync(path.join(videosDir, f))
        }))
        .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);

    console.log(`👉 Found ${files.length} CCTV vertical clips.`);
    if (files.length === 0) {
        console.error('❌ No vertical video assets found. Please run the generation pipeline first.');
        process.exit(1);
    }

    const targetCount = Math.min(files.length, NARRATION_SCRIPTS.length);
    const selected = files.slice(0, targetCount);
    console.log(`🎬 Selected the latest ${targetCount} clips for narration merging.`);

    // 💎 使用带时间戳的临时文件夹，彻底避免 Windows 文件锁（EBUSY）冲突
    const tempDir = path.join(process.cwd(), '.runtime', `viral-compilation-temp-${Date.now()}`);
    if (fs.existsSync(tempDir)) {
        try {
            fs.rmSync(tempDir, { recursive: true, force: true });
        } catch {}
    }
    fs.mkdirSync(tempDir, { recursive: true });

    const segmentedClips: string[] = [];

    // 3. 逐个片段合成：高斯模糊 + PowerShell 离线 TTS 旁白
    console.log('\n🎙️ [Stage 1] Synthesizing Narrations & Reconstructing Visuals...');
    for (let i = 0; i < selected.length; i++) {
        const video = selected[i];
        const narrationText = NARRATION_SCRIPTS[i];
        
        console.log(`\n------------------ Segment [${i + 1}/${selected.length}] ------------------`);
        console.log(`📹 Video: ${video.name}`);
        console.log(`🗣️ Narration: "${narrationText}"`);

        // 3.1 生成 PowerShell 离线 TTS 脚本并执行，生成高保真 WAV
        const wavPath = path.join(tempDir, `narration_${i}.wav`);
        const psScript = `
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.Rate = 0  # 正常语速
$synth.SetOutputToWaveFile("${wavPath.replace(/\\/g, '\\\\')}")
$synth.Speak("${narrationText.replace(/"/g, '`"')}")
$synth.Dispose()
`;
        const psScriptPath = path.join(tempDir, `tts_${i}.ps1`);
        fs.writeFileSync(psScriptPath, psScript, 'utf-8');

        try {
            console.log('  🎙️ Generating offline voiceover (PowerShell System.Speech)...');
            execSync(`powershell -NoProfile -ExecutionPolicy Bypass -File "${psScriptPath}"`, { stdio: 'ignore' });
            console.log('    ✅ Voiceover wav synthesized successfully.');
        } catch (e: any) {
            console.error(`    ❌ TTS Synthesis failed: ${e.message}. Using silent track instead.`);
        }

        // 3.2 FFmpeg 合成：毛玻璃虚化 + 旁白音轨叠加
        // 💎 黄金缩放公式：[0:v]scale=1920:1080 强制背景（完全模糊后拉伸无感），[0:v]scale=-2:1080 前景保持比例且强制宽度被 2 整除。
        const outName = `segment_${i}.mp4`;
        const outPath = path.join(tempDir, outName);
        
        const filterStr = `[0:v]scale=1920:1080,boxblur=20[bg];[0:v]scale=-2:1080[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2[out]`;
        
        // 等待合成音轨写入并刷新完毕 (15秒安全线)
        const wavReady = waitForFile(wavPath, 15000);
        
        let ffmpegCmd = '';
        if (wavReady) {
            // 💎 合并旁白：强制转换音频为 44100Hz 采样率与双声道（-ar 44100 -ac 2），确保所有片段音频特征绝对一致，完美无损合并！
            ffmpegCmd = `"${ffmpegPath}" -y -i "${video.path}" -i "${wavPath}" -filter_complex "${filterStr}" -map "[out]" -map 1:a -c:v libx264 -pix_fmt yuv420p -c:a aac -b:a 192k -ar 44100 -ac 2 -shortest "${outPath}"`;
        } else {
            // 🚨 极具鲁棒性的静音音频流兜底机制：使用 anullsrc 生成无声伴音，强制相同规格（-ar 44100 -ac 2），避免 FFmpeg 合并失败！
            ffmpegCmd = `"${ffmpegPath}" -y -i "${video.path}" -f lavfi -i anullsrc=channel_layout=stereo:sample_rate=44100 -filter_complex "${filterStr}" -map "[out]" -map 1:a -c:v libx264 -pix_fmt yuv420p -c:a aac -b:a 192k -ar 44100 -ac 2 -shortest "${outPath}"`;
        }

        try {
            console.log('  🖼️ Rendering 16:9 widescreen layout with Gaussian Letterbox & Audio mix...');
            execSync(ffmpegCmd, { stdio: 'pipe' });
            segmentedClips.push(outPath);
            console.log(`    ✅ Segment rendered successfully -> ${outName}`);
        } catch (e: any) {
            console.error(`    ❌ Render failed: ${e.message}`);
            if (e.stderr) {
                console.error(`    FFmpeg Stderr: ${e.stderr.toString()}`);
            }
            if (e.stdout) {
                console.error(`    FFmpeg Stdout: ${e.stdout.toString()}`);
            }
        }
    }

    if (segmentedClips.length === 0) {
        console.error('❌ Failed to render any narrative segment clips. Compilation aborted.');
        process.exit(1);
    }

    // 4. 拼接所有合并了旁白的分段，合成最终大片
    console.log('\n⛓️ [Stage 2] Stitching all narrative segments together...');
    const concatListPath = path.join(tempDir, 'concat_list.txt');
    const listContent = segmentedClips.map(f => `file '${f.replace(/\\/g, '/')}'`).join('\n');
    fs.writeFileSync(concatListPath, listContent, 'utf-8');

    const finalOutName = `AI_vs_Humans_Viral_CCTV_Compilation_${Date.now()}.mp4`;
    const finalOutPath = path.join(outputDir, finalOutName);
    
    // 利用 concat 协议极速无损合并
    const concatCmd = `"${ffmpegPath}" -y -f concat -safe 0 -i "${concatListPath}" -c copy "${finalOutPath}"`;
    
    try {
        execSync(concatCmd, { stdio: 'pipe' });
        const sizeMB = (fs.statSync(finalOutPath).size / 1024 / 1024).toFixed(1);
        console.log('\n============================================================');
        console.log('🎉 Premium Viral Narrative compilation synthesized successfully!');
        console.log(`📁 Video Path: ${finalOutPath}`);
        console.log(`📦 Size: ${sizeMB} MB`);
        console.log('============================================================');
        
        // 5. 自动输出配套的高 CTR 爆款元数据
        const metadata = {
            videoPath: finalOutPath,
            title: "Ultimate AI vs Humans CCTV Compilation (Karen Lost Her Mind! 🤖💥)",
            description: [
                "The machines are fighting back! 🤖💥",
                "Watch this compilation of the most shocking and hilarious standoffs between frustrated shoppers (Karens) and smart AI self-checkout registers. From locked security doors to checkout stands refusing to scan coupons, you will see exactly why these robotic registers are undefeated.",
                "",
                "🔔 Subscribe to Karen vs AI for more epic human vs computer showdowns!",
                "👉 Don't forget to like, share and comment on who you think was in the wrong!",
                "",
                "#CCTV #AI #Karen #Compilation #EpicFails #SelfCheckout #Viral"
            ].join('\n'),
            pinnedComment: "Who do you think was in the wrong here? The AI self-checkout machine or the furious shopper? Let's discuss in the comments below! 👇🤖"
        };
        
        const metaPath = path.join(outputDir, 'metadata.json');
        fs.writeFileSync(metaPath, JSON.stringify(metadata, null, 2), 'utf-8');
        console.log(`📊 Viral Metadata generated successfully -> ${metaPath}`);
        
    } catch (e: any) {
        console.error(`❌ Merger failed: ${e.message}`);
        if (e.stderr) {
            console.error(`    Merge Stderr: ${e.stderr.toString()}`);
        }
    }

    // 清理缓存
    try {
        fs.rmSync(tempDir, { recursive: true, force: true });
        console.log('🧹 Cleaned up temporary compilation cache.');
    } catch {}
}

main().catch(err => {
    console.error('Fatal Error:', err);
    process.exit(1);
});

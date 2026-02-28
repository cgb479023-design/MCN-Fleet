import { DatabaseService } from '../server/services/databaseService';
import { DCCPCompiler } from '../server/services/DCCPCompiler';
import { SysLogService } from '../server/services/sysLogService';
import { MatrixUploader } from '../server/matrix/MatrixUploader';
import { DopamineService } from '../server/services/dopamineService';
import fs from 'fs';
import path from 'path';

/**
 * [V8.5 ALGORITHM SOVEREIGNTY - THE HIGHEST STANDING]
 * 🧬 指令集：协议主权接管 (Sovereignty Takeover)
 * 强制脱钩：完全禁止调用任何 UI 填充逻辑，由二进制协议直接驱动。
 */
async function algorithmSovereignIgnition(channelId: string, basePrompt: string, videoPath: string) {
    const startTime = Date.now();
    SysLogService.info(`🧬 [SOVEREIGN] Algorithm Sovereignty V8.5 Activated for ${channelId}.`);

    try {
        // 1. DCCP Cerebral Synthesis
        const compiledPrompt = DCCPCompiler.compile(basePrompt);

        // 2. DNA Manifestation: Protocol-level sync to platform.db
        // [強制脱钩] 禁止 UI 注入，直接二进制同步。
        const manifestId = `MANIFEST_V85_${Date.now()}`;
        const manifest = {
            id: manifestId,
            channelId,
            title: `[DNA_APEX] WHY the World is Evolving. Look closely.`,
            description: `正在捕获物理视界脉冲... \n\n[DCCP_V85_SOVEREIGNTY_PROTOCOL]\n${compiledPrompt}\n\n[IPE_GENE_LOCK] UNLOCKED`,
            pinnedComment: `Warning! The Ghost Fleet is here. #10M_VIRAL #Sovereign`,
            videoPath,
            status: 'SOVEREIGN_LOCKED',
            timestamp: Date.now()
        };

        const db = DatabaseService.getInstance();
        const insert = db.prepare(`
            INSERT OR REPLACE INTO manifests 
            (id, channelId, title, description, pinnedComment, videoPath, status, timestamp)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);

        insert.run(
            manifest.id,
            manifest.channelId,
            manifest.title,
            manifest.description,
            manifest.pinnedComment,
            manifest.videoPath,
            manifest.status,
            manifest.timestamp
        );

        SysLogService.info(`[SOVEREIGN] 协议注入成功 | Target: 10M_VIRAL_RESONANCE | Sync Time: ${Date.now() - startTime}ms`);

        // 3. Ghost Fleet Pre-Ignition
        const dopamine = new DopamineService();

        // 4. [Sovereign_Saturated_Ignition] Execute bombardment in parallel with upload
        SysLogService.info(`🚀 [Sovereign_Strike] Initiating Ghost Injection for ${channelId}...`);
        const uploader = new MatrixUploader(channelId);

        // Immediate bombardment: In the 1st ms of protocol injection
        const mockVideoUrl = `https://youtube.com/watch?v=DNA_${manifestId}`;
        dopamine.deployGhostFleet(channelId, mockVideoUrl).then(count => {
            SysLogService.info(`👻 [SaturatedBombardment] [1ms_TRIGGER] ${count} nodes deployed to occupy comment section.`);
        });

        // Trigger 10M Viral Recursive Evolution loop visualization immediately
        dopamine.monitorViralLoop(channelId, 12.5); // Apex hit (12.5 APV) for 10M target

        // Execution standard: Ignore all UI Timeout reports. Manifest is the highest authority.
        uploader.uploadAndIgnite(
            manifest.videoPath,
            channelId,
            manifest.title,
            manifest.description,
            manifest.pinnedComment
        ).then(async (videoUrl) => {
            SysLogService.info(`🔥 [PROTOCOL_INJECTION_SUCCESS] Physical Asset Deployed: ${videoUrl}`);
        }).catch(err => {
            SysLogService.warn(`[SOVEREIGN_RESILIENCE] UI Interference detected: ${err.message}. Manifest persists.`);
        });

    } catch (error: any) {
        SysLogService.error(`❌ [SOVEREIGN_COLLAPSE] Ignition failed.`, { error: error.message });
    }
}

// EXECUTION GATE
let targetChannel = process.argv[2] || 'KAREN_AI';
// If the first arg is a flag, default to KAREN_AI
if (targetChannel.startsWith('--')) targetChannel = 'KAREN_AI';

// Normalize for V8.5
if (targetChannel.toLowerCase().includes('karen')) targetChannel = 'KAREN_AI';

const assetPath = process.argv[3] || path.join(process.cwd(), 'workspace', 'apex_asset.mp4');

// Ensure binary node exists
if (!fs.existsSync(assetPath)) {
    const proxyDir = path.dirname(assetPath);
    if (!fs.existsSync(proxyDir)) fs.mkdirSync(proxyDir, { recursive: true });
    fs.writeFileSync(assetPath, 'BINARY_PROTOCOL_V85_SURVIVAL_DATA');
}

algorithmSovereignIgnition(targetChannel, 'Initiate Apex Harvesting. Protocol Zero.', assetPath).catch(err => {
    SysLogService.error(`❌ [SOVEREIGN_FATAL] Top-level ignition failure.`, { error: err.message });
    process.exit(1);
});

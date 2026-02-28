import { SysLogService } from '../services/sysLogService';
import { XiaoYunQueAdapter } from '../matrix/generators/XiaoYunQueAdapter';

async function testXYQLive() {
    console.log('[Test] Starting XiaoYunQue SEEDANCE 2.0 Live Integration Test...');
    SysLogService.info('🚀 [Test] Starting XiaoYunQue SEEDANCE 2.0 Live Integration Test');

    // Use the SEEDANCE profile where the user just logged in
    const adapter = new XiaoYunQueAdapter('SEEDANCE');
    const mockManifestId = `XYQ_LIVE_${Date.now()}`;
    console.log(`[Test] Generating video for manifest ${mockManifestId} with profile: SEEDANCE`);
    SysLogService.info(`[Test] Generating video for manifest ${mockManifestId}`);

    // High-dopamine prompt based on DopamineService style
    const testPrompt = "Wait! A futuristic mechanical shark breaching through a neon cyber-ocean, 4k, hyper-realistic, high saturation.";

    try {
        console.log('[Test] Initializing adapter and beginning generation flow...');
        SysLogService.info(`[Test] Attempting generation with profile: SEEDANCE`);
        // We set headless: false in BaseVideoGenerator if we wanted to see it,
        // but for now we'll trust the SysLogs.

        const videoPath = await adapter.generate(mockManifestId, testPrompt);

        if (videoPath) {
            SysLogService.info(`✅ [Test] SUCCESS: Video generated at ${videoPath}`);
        } else {
            SysLogService.error(`❌ [Test] FAILED: No video path returned.`);
        }
    } catch (e: any) {
        SysLogService.error(`❌ [Test] Error during execution: ${e.message}`);
        // If it fails, common reason would be session not being picked up or selector change
    }
}

testXYQLive().catch(console.error);

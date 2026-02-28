import { AIProviderFactory } from '../server/services/AIProviderFactory';
import { SysLogService } from '../server/services/sysLogService';

/**
 * Diagnostic script to verify the Web Ghost Engine failover logic.
 */
async function testFailover() {
    SysLogService.info('🚀 Starting Web Ghost Engine Failover Test...');

    const testPrompt = "Generate a viral YouTube title about a futuristic cyberpunk car crash.";

    try {
        SysLogService.info('--- Initializing Triple-Engine Check ---');

        // Execute with failover
        const result = await AIProviderFactory.executeWithFailover(testPrompt);

        console.log('\n--- TEST RESULT ---');
        console.log(result);
        console.log('-------------------\n');

        if (result && result.length > 20) {
            SysLogService.info('✅ SUCCESS: Content generated through the failover matrix.');
        } else {
            SysLogService.error('❌ FAILURE: Response was empty or too short.');
        }

    } catch (error: any) {
        SysLogService.error('❌ FATAL ERROR: Failover matrix collapsed.', { error: error.message });
    } finally {
        // Essential: Cleanup contexts to avoid hanging processes
        await AIProviderFactory.cleanupAll();
        SysLogService.info('🏁 Test completed. Resources released.');
    }
}

testFailover().catch(err => console.error('Unhandled Rejection:', err));

import { AutonomousOrchestrator } from '../services/autonomousOrchestrator';
import { SysLogService } from '../services/sysLogService';
import * as dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.join(process.cwd(), '.env.strict-real') });
process.env.AI_PROVIDER_SEQUENCE = 'Bridge8318';
process.env.BRIDGE_8318_MODEL = 'claude-sonnet-4-5';

async function triggerCycle() {
    SysLogService.info('=== MANUALLY TRIGGERING AUTONOMOUS CYCLE ===');
    const orchestrator = new AutonomousOrchestrator();
    (orchestrator as any).isRunning = true;
    
    const channelId = 'KAREN_AI';
    
    try {
        SysLogService.info(`[Trigger] Starting neural loop for ${channelId}...`);
        // We run the neuralLoop which is a while loop. 
        // We'll set isRunning to false after the first successful iteration or error.
        const originalNeuralLoop = (orchestrator as any).neuralLoop;
        
        // Wrap the loop to terminate after one pass
        const originalSleep = (orchestrator as any).sleep;
        (orchestrator as any).sleep = async (ms: number) => {
            SysLogService.info(`[Trigger] Intercepted sleep for ${ms}ms. Terminating loop for single-pass test.`);
            (orchestrator as any).isRunning = false;
            return Promise.resolve();
        };

        await (orchestrator as any).neuralLoop(channelId);
        SysLogService.info('=== CYCLE COMPLETED ===');
    } catch (error: any) {
        SysLogService.error('Cycle failed', { error: error.message });
        process.exit(1);
    }
}

triggerCycle();

import { AutonomousOrchestrator } from '../server/services/autonomousOrchestrator';
import { FleetManager } from '../server/services/fleetManager';
import { DatabaseService } from '../server/services/databaseService';
import { SysLogService } from '../server/services/sysLogService';

async function runV8StressTest() {
    SysLogService.info("==== INITIATING V8.0 FULL-CHAIN STRESS TEST ====");
    SysLogService.info("Goal: 3 Parallel Plans (AskStudio -> Veo -> Geminigen -> Vids -> Publish)");

    const fleetManager = new FleetManager();
    const db = DatabaseService.getInstance();

    // Create 3 temporary test channels
    const targetChannels = ['TEST_NODE_1', 'TEST_NODE_2', 'TEST_NODE_3'];
    const allChannels = fleetManager.getChannels();

    let dbUpdated = false;
    for (const ch of targetChannels) {
        if (!allChannels.find(c => c.id === ch)) {
            allChannels.push({
                id: ch,
                name: ch,
                niche: 'Cyberpunk Tech Reviews',
                uploadFrequencyHours: 1,
                status: 'active',
                survivalTier: 'NORMAL',
                birthTime: Date.now(),
                genesis: true
            } as any); // Added 'as any' to match the provided snippet, though it wasn't in the original.
            dbUpdated = true;
        }
    }

    if (dbUpdated) {
        fleetManager.saveChannels(allChannels);
        SysLogService.info("Database initialized with 3 test nodes loaded with survival gas.");

        // Ensure they have gas (after channel is inserted due to FK)
        for (const ch of targetChannels) {
            db.prepare('INSERT OR REPLACE INTO wallets (channelId, balance) VALUES (?, ?)').run(
                ch, '10.0000'
            );
        }
    }

    const orchestrator = new AutonomousOrchestrator();

    // MOCK: Bypass physical AskStudio UI to directly stress test V8 Synthesis
    (orchestrator as any).dopamineService.generateLethalContent = async () => {
        SysLogService.info("[AskStudio Mock] Bypassing physical UI to stress test V8.0 Pipeline.");
        return {
            content: {
                title: "V8.0 Synth Generation",
                description: "Stress Testing Veo and Geminigen",
                pinnedComment: "Enjoy!"
            }
        };
    };

    orchestrator.start();

    // The orchestrator will pick up the 'active' channels automatically.
    SysLogService.info("Orchestrator online. Awaiting neural loop assimilation...");

    // Let it run for 3 minutes to observe the full chain, then gracefully exit
    setTimeout(() => {
        SysLogService.info("==== V8.0 FULL-CHAIN STRESS TEST CONCLUDED ====");
        orchestrator.stop();
        process.exit(0);
    }, 180000);
}

runV8StressTest().catch(e => {
    console.error("Stress Test failed:", e);
    process.exit(1);
});

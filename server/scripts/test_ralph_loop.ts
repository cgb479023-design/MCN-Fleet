import { DatabaseService } from '../services/databaseService';
import { RalphLoopOrchestrator } from '../services/RalphLoopOrchestrator';
import { SysLogService } from '../services/sysLogService';

async function testRalphLoop() {
    console.log('[Test] Initializing Ralph Loop Integration Test');
    SysLogService.info('[Test] Initializing Ralph Loop Integration Test');

    const db = DatabaseService.getInstance();

    // Inject a dummy plan into manifesting phase
    const testId = `TEST_PLAN_${Date.now()}`;
    const now = new Date();
    // Schedule for 1 minute from now to test the time gate
    const scheduleDate = new Date(now.getTime() + 60000);

    // Format date as "YYYY-MM-DD"
    const dateStr = scheduleDate.toISOString().split('T')[0];

    // Format time as "HH:MM"
    const hours = String(scheduleDate.getHours()).padStart(2, '0');
    const minutes = String(scheduleDate.getMinutes()).padStart(2, '0');
    const timeStr = `${hours}:${minutes}`;

    db.prepare(`
        INSERT INTO manifests (id, channelId, title, description, pinnedComment, status, scheduledDate, scheduledTime, timestamp)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        testId,
        'KAREN_AI',
        '🚨 Wait! Testing Ralph Loop Engine',
        'Testing the fully autonomous end-to-end YouTube pipeline #test',
        'Did you see the orchestrator work at 0:01? 👀',
        'GENERATING', // Start state
        dateStr,
        timeStr,
        Date.now()
    );

    console.log(`[Test] Injected Test Plan -> ID: ${testId} | Scheduled for: ${dateStr} ${timeStr}`);
    SysLogService.info(`[Test] Injected Test Plan -> ID: ${testId} | Scheduled for: ${dateStr} ${timeStr}`);

    // Start Orchestrator
    const orchestrator = new RalphLoopOrchestrator();
    orchestrator.start();

    console.log('[Test] Orchestrator running. Leave this process open to watch logs. Press Ctrl+C to exit.');
    SysLogService.info('[Test] Orchestrator running. Leave this process open to watch logs. Press Ctrl+C to exit.');

    // We let it run. The orchestrator will periodically poll the DB and move states:
    // GENERATING -> GENERATED -> UPLOADING -> SCHEDULED -> PUBLISHED (and comment)
}

testRalphLoop().catch(console.error);

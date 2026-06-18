import { DatabaseService } from '../server/services/databaseService';
import { UniverseScheduler } from '../server/services/UniverseScheduler';
import { RalphLoopOrchestrator } from '../server/services/RalphLoopOrchestrator';
import { AIProviderFactory } from '../server/services/AIProviderFactory';
import fs from 'fs';
import path from 'path';

async function runTest() {
  console.log('========================================================');
  console.log('🧪 RUNNING INTEGRATION TEST: RALPHLOOP NARRATIVE ENGINE');
  console.log('========================================================');

  // Configure test environment variables
  const originalRealMode = process.env.E2E_REAL_MODE;
  const originalAllowSynth = process.env.E2E_ALLOW_SYNTHETIC_VIDEO;
  
  process.env.E2E_REAL_MODE = 'false';
  process.env.E2E_ALLOW_SYNTHETIC_VIDEO = 'true';

  const db = DatabaseService.getInstance();
  const universeId = 'protocol_guardian';

  // Backup original events and manifests counts/data
  const originalEvents = db.prepare('SELECT * FROM events WHERE universeId = ?').all(universeId) as any[];
  const originalManifestsCount = (db.prepare('SELECT COUNT(*) as count FROM manifests').get() as any).count;
  
  console.log(`- Backup complete. Original Events: ${originalEvents.length}, Manifests: ${originalManifestsCount}`);

  // Intercept/Stub AIProviderFactory
  const originalExecute = AIProviderFactory.executeWithFailover;
  AIProviderFactory.executeWithFailover = async (prompt: string) => {
    if (prompt.includes('CRITICAL TASK: Generate exactly 3 subsequent new events')) {
      console.log('  [AI Stub] Intercepted event queue generation query.');
      return JSON.stringify([
        {
          id: 'case_149',
          name: 'CASE-149: Perimeter Boundary Breach',
          description: 'Guardian-01 sensors report brief thermal anomalies matching unauthorized human traversal patterns near containment Sector 4.',
          timeline: 'timeline_primary_a',
          status: 'READY',
          traitsImpact: {
            threatLevel: 8,
            assignedGuardian: 'Guardian-01',
            type: 'mainline'
          }
        },
        {
          id: 'case_150',
          name: 'CASE-150: False Emergency Decoy Broadcast',
          description: 'A localized civilian network flooding decoy alert warning of false anomalies, attempting to draw Guardian resources away.',
          timeline: 'timeline_primary_a',
          status: 'READY',
          traitsImpact: {
            threatLevel: 4,
            assignedGuardian: 'Guardian-01',
            type: 'sideline'
          }
        },
        {
          id: 'case_151',
          name: 'CASE-151: Core File Parity Quarantine',
          description: 'System archives quarantine critical parts of historical databases after parity errors are triggered by background processes.',
          timeline: 'timeline_primary_a',
          status: 'READY',
          traitsImpact: {
            threatLevel: 7,
            assignedGuardian: 'Guardian-01',
            type: 'worldview'
          }
        }
      ]);
    } else if (prompt.includes('CRITICAL EVENT TO ADAPT')) {
      console.log('  [AI Stub] Intercepted episode screenplay generation query.');
      return JSON.stringify({
        title: 'Wait! CASE-1: Cybernetic Perimeter Anomaly Detected',
        description: 'CCTV footage analysis of unauthorized drone scanning near Sectors. Deployed containment response routines.',
        pinnedComment: 'Look! Did the drone match containment signatures? Share your theory below! 👇',
        videoPrompt: 'Smartphone vertical recording, photorealistic grainy low-fi vertical recording. A generic adult shopper rudely hits an unbranded drone at 0.0s. At 1.2s the screen flashes red with a harmless warning beep. Use fast cuts; no shot lasts over 2.5s. Between 4.5s and 7.5s, the machine sprays harmless foam onto the shopper jacket as slapstick instant karma. Total duration 8.9s. The final frame matches the opening frame for a seamless loop.',
        preferredPlatform: 'geminigen',
        viralProtocol: {
          hookWindowSeconds: 0.8,
          patternInterruptSecond: 1.2,
          maxShotDurationSeconds: 2.5,
          payoffStartSecond: 4.5,
          payoffEndSecond: 7.5,
          totalDurationSeconds: 8.9,
          loopClosure: true,
          requiredAesthetic: 'Smartphone vertical recording',
          conflictType: 'Human vs AI Robot'
        }
      });
    }
    throw new Error(`Unexpected mock prompt: ${prompt}`);
  };

  const ralphLoop = new RalphLoopOrchestrator();
  const cleanupFiles: string[] = [];

  try {
    // 1. Reset all existing events to 'PROCESSED' to trigger EventGenerator
    console.log('\n[TEST 1] Resetting events to PROCESSED to trigger event creation cascade...');
    db.prepare("UPDATE events SET status = 'PROCESSED' WHERE universeId = ?").run(universeId);

    // 2. Run the cascade tick manually
    console.log('\n[TEST 2] Executing RalphLoopOrchestrator.tick() - Cycle 1 (Narrative Generation)...');
    
    // This will invoke UniverseScheduler.runCycle() which:
    // - checks queue -> count is 0 -> creates CASE-149, 150, 151
    // - checks oldest READY -> consumes CASE-149 -> inserts Manifest (status = PLANNED), marks event as PROCESSED.
    // And then RalphLoopOrchestrator ticks, claims the PLANNED manifest, and runs VideoGenerationService.generateVideo() async.
    await (ralphLoop as any).tick();

    // Verify database events updated
    const readyEvents = db.prepare("SELECT * FROM events WHERE universeId = ? AND status = 'READY'").all(universeId) as any[];
    console.log(`- Remaining READY events in queue: ${readyEvents.length} (Expected: 2, since 3 generated and 1 consumed)`);
    if (readyEvents.length !== 2) {
      throw new Error(`Expected exactly 2 READY events remaining, got ${readyEvents.length}`);
    }

    // Find the newly created planned manifest
    let manifest = db.prepare("SELECT * FROM manifests WHERE eventId = 'case_149'").get() as any;
    if (!manifest) {
      throw new Error('Planned manifest for case_149 was not created.');
    }
    console.log(`- Created Manifest ID: ${manifest.id}`);
    console.log(`- Title: "${manifest.title}"`);
    console.log(`- Scheduled Date/Time: ${manifest.scheduledDate} ${manifest.scheduledTime}`);

    // Wait for the asynchronous synthetic video generation and upload to progress
    console.log('\n[TEST 3] Waiting for synthetic video file generation and upload to progress...');
    let passed = false;
    for (let attempt = 1; attempt <= 20; attempt++) {
      manifest = db.prepare("SELECT * FROM manifests WHERE id = ?").get(manifest.id) as any;
      if (manifest && ['GENERATED_ASSET', 'PUBLISH_VERIFYING', 'PUBLISHED', 'SCHEDULED'].includes(manifest.status)) {
        passed = true;
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 250));
    }

    if (!passed) {
      throw new Error(`Video generation timed out or failed. Manifest status: ${manifest?.status}, error: ${manifest?.lastError}`);
    }
    console.log(`- Manifest status reached: ${manifest.status}`);
    console.log(`- Local Video Path: ${manifest.localVideoPath}`);
    if (manifest.localVideoPath && fs.existsSync(manifest.localVideoPath)) {
      cleanupFiles.push(manifest.localVideoPath);
    }

    // 3. Trigger tick() if not yet uploaded to complete simulation
    console.log('\n[TEST 4] Simulating upload completion if not already done...');
    if (manifest.status === 'GENERATED_ASSET' || manifest.status === 'PUBLISH_VERIFYING') {
      await (ralphLoop as any).tick();
      manifest = db.prepare("SELECT * FROM manifests WHERE id = ?").get(manifest.id) as any;
    }

    console.log(`- Manifest Final Status: ${manifest.status} (Expected: SCHEDULED or PUBLISHED)`);
    console.log(`- YouTube Video ID: ${manifest.youtubeVideoId}`);

    if (!['SCHEDULED', 'PUBLISHED'].includes(manifest.status) || !manifest.youtubeVideoId) {
      throw new Error(`Manifest was not advanced to SCHEDULED or PUBLISHED status. Got: ${manifest.status}`);
    }

    console.log('✅ RalphLoop high-dimensional state-driven evolution loop successfully verified!');

  } finally {
    console.log('\n[TEST 5] Tearing down and rolling back database modifications...');

    // Delete generated test manifests
    db.prepare("DELETE FROM manifests WHERE eventId IN ('case_149', 'case_150', 'case_151')").run();
    db.prepare("DELETE FROM events WHERE id IN ('case_149', 'case_150', 'case_151')").run();
    console.log('- Test manifests and events removed.');

    // Revert target event statuses back to original state
    const updateEventStmt = db.prepare('UPDATE events SET status = ?, updatedAt = ? WHERE id = ?');
    db.transaction(() => {
      for (const ev of originalEvents) {
        updateEventStmt.run(ev.status, ev.updatedAt, ev.id);
      }
    })();
    console.log('- Restored original events status.');

    // Clean up created files
    for (const file of cleanupFiles) {
      try {
        if (fs.existsSync(file)) {
          fs.unlinkSync(file);
          console.log(`- Cleaned up generated file: ${file}`);
        }
      } catch (err: any) {
        console.warn(`- Failed to delete file ${file}: ${err.message}`);
      }
    }

    // Restore environment variables
    if (originalRealMode !== undefined) process.env.E2E_REAL_MODE = originalRealMode;
    if (originalAllowSynth !== undefined) process.env.E2E_ALLOW_SYNTHETIC_VIDEO = originalAllowSynth;
    AIProviderFactory.executeWithFailover = originalExecute;

    console.log('✅ System environment and database successfully restored.');
  }

  console.log('\n========================================================');
  console.log('🎉 ALL INTEGRATION TESTS PASSED SUCCESSFULLY! ');
  console.log('========================================================');
}

runTest().catch(err => {
  console.error('\n❌ INTEGRATION TEST FAILED:', err);
  process.exit(1);
});

import { DatabaseService } from '../server/services/databaseService';
import { EpisodeGeneratorService } from '../server/services/EpisodeGeneratorService';
import { AIProviderFactory } from '../server/services/AIProviderFactory';

async function runTest() {
  console.log('========================================================');
  console.log('🧪 RUNNING INTEGRATION TEST: EPISODE GENERATION ENGINE');
  console.log('========================================================');

  const db = DatabaseService.getInstance();
  const universeId = 'protocol_guardian';

  // 1. Fetch current READY events to check initial queue status
  const readyEventsBefore = db.prepare(`
    SELECT * FROM events 
    WHERE universeId = ? AND status = 'READY'
    ORDER BY ROWID ASC
  `).all(universeId) as any[];

  console.log(`- Initial queue size: ${readyEventsBefore.length} READY events.`);
  if (readyEventsBefore.length === 0) {
    throw new Error('No READY events found. Run seed script first.');
  }

  // We will target the first two events for testing (Happy Path & Fallback Path)
  const targetEvent1 = readyEventsBefore[0];
  const targetEvent2 = readyEventsBefore[1] || targetEvent1; // fallback if only one event

  console.log(`- Target Event 1 (Happy Path): ${targetEvent1.id} | ${targetEvent1.name}`);
  console.log(`- Target Event 2 (Fallback Path): ${targetEvent2.id} | ${targetEvent2.name}`);

  // Backup original status of target events to restore them later
  const backupEvent1Status = targetEvent1.status;
  const backupEvent2Status = targetEvent2.status;

  const createdManifestIds: string[] = [];

  try {
    // Save original execute function
    const originalExecute = AIProviderFactory.executeWithFailover;

    // --- 2. Test Happy Path (Stubbed AI Response) ---
    console.log('\n[TEST 1] Processing Event 1 with Stubbed AI response (Happy Path)...');

    AIProviderFactory.executeWithFailover = async (prompt: string) => {
      console.log('  [Stub] executeWithFailover called.');
      return JSON.stringify({
        title: 'Wait! CASE-1: Cybernetic Perimeter Anomaly Detected',
        description: 'Analysis of localized drone activity showing scanning routines near Sectors. Guardian network response deployed.',
        pinnedComment: 'Look! Did the drone signature match known anomalies? Leave your comments! 👇',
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
    };

    const episode1 = await EpisodeGeneratorService.generateEpisodeFromQueue(universeId);
    if (!episode1) {
      throw new Error('Episode generation returned null.');
    }

    console.log(`- Generated Episode Title: "${episode1.title}"`);

    // Verify Event 1 was marked as PROCESSED
    const updatedEvent1 = db.prepare('SELECT status FROM events WHERE id = ?').get(targetEvent1.id) as any;
    console.log(`- Event 1 DB status: ${updatedEvent1.status} (Expected: PROCESSED)`);
    if (updatedEvent1.status !== 'PROCESSED') {
      throw new Error('Event 1 was not marked as PROCESSED.');
    }

    // Verify Manifest was created
    const manifest1 = db.prepare(`
      SELECT * FROM manifests 
      WHERE universeId = ? AND eventId = ? AND status = 'PLANNED'
    `).get(universeId, targetEvent1.id) as any;

    if (!manifest1) {
      throw new Error('Corresponding manifest was not inserted.');
    }
    createdManifestIds.push(manifest1.id);

    console.log('- Manifest Persisted Fields:');
    console.log(`  * ID: ${manifest1.id}`);
    console.log(`  * Title: ${manifest1.title}`);
    console.log(`  * Universe ID: ${manifest1.universeId}`);
    console.log(`  * Event ID: ${manifest1.eventId}`);
    console.log(`  * Episode Number: ${manifest1.episodeNumber}`);
    console.log(`  * Character IDs: ${manifest1.characterIds}`);
    console.log(`  * Canonical: ${manifest1.canonical}`);

    if (manifest1.universeId !== universeId || manifest1.eventId !== targetEvent1.id) {
      throw new Error('Manifest fields universeId or eventId do not match.');
    }

    console.log('✅ Happy Path episode generation verified.');

    // --- 3. Test Fallback Path (Self-Healing on AI Failure) ---
    if (targetEvent2.id !== targetEvent1.id) {
      console.log('\n[TEST 2] Processing Event 2 with simulated AI failure (Fallback Path)...');

      AIProviderFactory.executeWithFailover = async (prompt: string) => {
        console.log('  [Stub] Simulating AI timeout error...');
        throw new Error('AI API rate limit exceeded.');
      };

      const episode2 = await EpisodeGeneratorService.generateEpisodeFromQueue(universeId);
      if (!episode2) {
        throw new Error('Episode generation returned null during fallback.');
      }

      console.log(`- Generated Fallback Episode Title: "${episode2.title}"`);

      // Verify Event 2 was marked as PROCESSED
      const updatedEvent2 = db.prepare('SELECT status FROM events WHERE id = ?').get(targetEvent2.id) as any;
      console.log(`- Event 2 DB status: ${updatedEvent2.status} (Expected: PROCESSED)`);
      if (updatedEvent2.status !== 'PROCESSED') {
        throw new Error('Event 2 was not marked as PROCESSED during fallback.');
      }

      // Verify Manifest was created
      const manifest2 = db.prepare(`
        SELECT * FROM manifests 
        WHERE universeId = ? AND eventId = ? AND status = 'PLANNED'
      `).get(universeId, targetEvent2.id) as any;

      if (!manifest2) {
        throw new Error('Corresponding fallback manifest was not inserted.');
      }
      createdManifestIds.push(manifest2.id);

      console.log('- Fallback Manifest Persisted Fields:');
      console.log(`  * ID: ${manifest2.id}`);
      console.log(`  * Title: ${manifest2.title}`);
      console.log(`  * Event ID: ${manifest2.eventId}`);
      console.log(`  * Episode Number: ${manifest2.episodeNumber}`);

      console.log('✅ Fallback Path episode generation verified.');
    }

    // Restore original execution function
    AIProviderFactory.executeWithFailover = originalExecute;

  } finally {
    // --- 4. Cleanup Database & Restore Statuses ---
    console.log('\n[TEST 3] Rolling back database modifications...');

    // Delete generated test manifests
    if (createdManifestIds.length > 0) {
      const deleteStmt = db.prepare('DELETE FROM manifests WHERE id = ?');
      db.transaction(() => {
        for (const id of createdManifestIds) {
          deleteStmt.run(id);
        }
      })();
      console.log(`- Deleted ${createdManifestIds.length} test manifests.`);
    }

    // Revert target event statuses back to original state
    const updateEventStmt = db.prepare('UPDATE events SET status = ?, updatedAt = ? WHERE id = ?');
    db.transaction(() => {
      updateEventStmt.run(backupEvent1Status, Date.now(), targetEvent1.id);
      if (targetEvent2.id !== targetEvent1.id) {
        updateEventStmt.run(backupEvent2Status, Date.now(), targetEvent2.id);
      }
    })();
    console.log('- Restored original events status.');
    console.log('✅ Database successfully restored to clean pre-test state.');
  }

  console.log('\n========================================================');
  console.log('🎉 ALL INTEGRATION TESTS PASSED SUCCESSFULLY! ');
  console.log('========================================================');
}

runTest().catch(err => {
  console.error('\n❌ INTEGRATION TEST FAILED:', err);
  process.exit(1);
});

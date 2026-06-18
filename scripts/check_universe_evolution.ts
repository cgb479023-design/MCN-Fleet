import { DatabaseService } from '../server/services/databaseService';
import { LoreService } from '../server/services/LoreService';
import { EventGeneratorService } from '../server/services/EventGeneratorService';
import { AIProviderFactory } from '../server/services/AIProviderFactory';

async function runTest() {
  console.log('========================================================');
  console.log('🧪 RUNNING INTEGRATION TEST: UNIVERSE EVOLUTION ENGINE');
  console.log('========================================================');

  const db = DatabaseService.getInstance();
  const universeId = 'protocol_guardian';

  // --- 1. Test LoreService Baseline ---
  console.log('\n[TEST 1] Verifying LoreService context prompt compilation...');
  const lore = LoreService.getUniverseLore(universeId);
  if (!lore) {
    throw new Error('Universe "protocol_guardian" not found in database. Seed it first.');
  }
  console.log(`- Universe Loaded: ${lore.name}`);
  console.log(`- Threat Level: ${lore.state.threatLevel}`);
  console.log(`- Anomalies: ${lore.state.anomaliesCount}`);
  
  const promptText = LoreService.getContextPrompt(universeId);
  if (!promptText.includes('LORE ENGINE ABSOLUTE DIRECTIVE') || !promptText.includes('Guardian-01')) {
    throw new Error('LoreService.getContextPrompt() output is incomplete or missing characters.');
  }
  console.log('✅ LoreService baseline verified successfully.');

  // Store original events to restore them at the end of the test
  const originalEvents = db.prepare('SELECT * FROM events WHERE universeId = ?').all(universeId) as any[];
  console.log(`- Backup complete. Found ${originalEvents.length} original events.`);

  try {
    // --- 2. Setup: Clear active events count to trigger generation ---
    console.log('\n[TEST 2] Setting existing events status to "PROCESSED" to empty queue...');
    db.prepare("UPDATE events SET status = 'PROCESSED' WHERE universeId = ?").run(universeId);

    const countRow = db.prepare("SELECT COUNT(*) as count FROM events WHERE universeId = ? AND status = 'READY'").get(universeId) as any;
    console.log(`- Active READY events count: ${countRow.count} (Should be 0)`);
    if (countRow.count !== 0) {
      throw new Error('Failed to reset events status.');
    }

    // --- 3. Test Happy Path (AI Generation via Stub) ---
    console.log('\n[TEST 3] Stubbing AIProviderFactory and generating new events (Happy Path)...');
    
    // Save original execute function
    const originalExecute = AIProviderFactory.executeWithFailover;

    // Stub executeWithFailover to return mock events
    AIProviderFactory.executeWithFailover = async (prompt: string) => {
      console.log('  [Stub] executeWithFailover intercepted prompt.');
      return JSON.stringify([
        {
          id: 'case_149',
          name: 'CASE-149: Secondary Infrastructure Attack',
          description: 'A rogue signal jammer targets the primary transmission hub in Industrial Zone Node 17, attempting to cut off remaining communication lines.',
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
          name: 'CASE-150: Fake Alert Decoy Broadcast',
          description: 'Local citizen terminals receive fake emergency broadcasts warning of a containment leak. Guardian-01 is checking Sector 4.',
          timeline: 'timeline_primary_a',
          status: 'READY',
          traitsImpact: {
            threatLevel: 5,
            assignedGuardian: 'Guardian-01',
            type: 'sideline'
          }
        },
        {
          id: 'case_151',
          name: 'CASE-151: Core Firewall Isolation Protocol',
          description: 'Central Command initiates partition isolations after identifying unauthorized access attempts into archives.',
          timeline: 'timeline_primary_a',
          status: 'READY',
          traitsImpact: {
            threatLevel: 7,
            assignedGuardian: 'Guardian-01',
            type: 'worldview'
          }
        }
      ]);
    };

    const insertedEvents = await EventGeneratorService.checkAndGenerateEvents(universeId);
    console.log(`- Inserted ${insertedEvents.length} events from AI response.`);
    if (insertedEvents.length !== 3) {
      throw new Error(`Expected exactly 3 inserted events, got ${insertedEvents.length}`);
    }

    // Check database to ensure cases exist and are READY
    const generatedRows = db.prepare(`
      SELECT * FROM events 
      WHERE universeId = ? AND id IN ('case_149', 'case_150', 'case_151') AND status = 'READY'
    `).all(universeId) as any[];

    console.log(`- Found ${generatedRows.length} ready events in DB (CASE-149, CASE-150, CASE-151)`);
    if (generatedRows.length !== 3) {
      throw new Error('Generated cases were not correctly persisted to database.');
    }

    for (const row of generatedRows) {
      const parsedImpact = JSON.parse(row.traitsImpact);
      console.log(`  * ${row.name} | Type: ${parsedImpact.type} | Threat: ${parsedImpact.threatLevel}`);
    }

    console.log('✅ AI happy-path event generation verified successfully.');

    // --- 4. Test Fallback Path (Self-Healing / Resiliency) ---
    console.log('\n[TEST 4] Testing self-healing fallback path on AI error...');
    
    // Clear queue again
    db.prepare("UPDATE events SET status = 'PROCESSED' WHERE universeId = ?").run(universeId);

    // Make the AI stub throw an error to simulate LLM downtime or parse error
    AIProviderFactory.executeWithFailover = async (prompt: string) => {
      console.log('  [Stub] Simulating AI Provider downtime / timeout...');
      throw new Error('AI API rate limit exceeded or network down.');
    };

    const fallbackInserted = await EventGeneratorService.checkAndGenerateEvents(universeId);
    console.log(`- Fallback inserted ${fallbackInserted.length} events.`);
    if (fallbackInserted.length !== 3) {
      throw new Error(`Expected 3 fallback events, got ${fallbackInserted.length}`);
    }

    // Since highest case was 151 (which we inserted and set to PROCESSED), next cases should be 152, 153, 154
    const fallbackRows = db.prepare(`
      SELECT * FROM events 
      WHERE universeId = ? AND id IN ('case_152', 'case_153', 'case_154') AND status = 'READY'
    `).all(universeId) as any[];

    console.log(`- Found ${fallbackRows.length} fallback ready events in DB (CASE-152, CASE-153, CASE-154)`);
    if (fallbackRows.length !== 3) {
      throw new Error('Fallback cases were not correctly persisted.');
    }

    for (const row of fallbackRows) {
      const parsedImpact = JSON.parse(row.traitsImpact);
      console.log(`  * ${row.name} | Type: ${parsedImpact.type} | Threat: ${parsedImpact.threatLevel}`);
    }

    console.log('✅ Fallback self-healing event generation verified successfully.');

    // Restore original execution function
    AIProviderFactory.executeWithFailover = originalExecute;

  } finally {
    // --- 5. Clean up and Restore original state ---
    console.log('\n[TEST 5] Restoring database to original pre-test state...');
    
    // Delete test cases (149 to 154)
    db.prepare(`
      DELETE FROM events 
      WHERE universeId = ? AND id IN ('case_149', 'case_150', 'case_151', 'case_152', 'case_153', 'case_154')
    `).run(universeId);
    
    // Restore original events
    const insertStmt = db.prepare(`
      INSERT OR REPLACE INTO events (id, universeId, name, description, timeline, status, traitsImpact, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    
    db.transaction(() => {
      for (const ev of originalEvents) {
        insertStmt.run(
          ev.id,
          ev.universeId,
          ev.name,
          ev.description,
          ev.timeline,
          ev.status,
          ev.traitsImpact,
          ev.createdAt,
          ev.updatedAt
        );
      }
    })();
    
    const restoredCount = db.prepare("SELECT COUNT(*) as count FROM events WHERE universeId = ?").get(universeId) as any;
    console.log(`- Original events count restored: ${restoredCount.count} (Expected: ${originalEvents.length})`);
    console.log('✅ DB clean restore completed.');
  }

  console.log('\n========================================================');
  console.log('🎉 ALL INTEGRATION TESTS PASSED SUCCESSFULLY! ');
  console.log('========================================================');
}

runTest().catch(err => {
  console.error('\n❌ INTEGRATION TEST FAILED:', err);
  process.exit(1);
});

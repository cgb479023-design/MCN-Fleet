import { DatabaseService } from '../server/services/databaseService';

async function seed() {
  console.log('=== Seeding Universe Context: Protocol Guardian ===');
  const db = DatabaseService.getInstance();
  const now = Date.now();

  // 1. Insert Universe
  db.prepare(`
    INSERT OR REPLACE INTO universes (id, name, description, loreRules, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    'protocol_guardian',
    'Protocol Guardian',
    'A world governed by autonomous Guardians maintaining social order and security protocols.',
    JSON.stringify({
      rules: [
        'Guardians must never harm human entities unless authorization overrides occur.',
        'Threat levels dictate defensive deployment rules.',
        'Timeline A is the primary historical axis.'
      ],
      state: {
        threatLevel: 'MODERATE',
        anomaliesCount: 17,
        openCasesCount: 143
      }
    }),
    now,
    now
  );
  console.log('✅ Universe "Protocol Guardian" seeded.');

  // 2. Insert Timeline
  db.prepare(`
    INSERT OR REPLACE INTO timelines (id, universeId, name, description, status, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    'timeline_primary_a',
    'protocol_guardian',
    'Primary Timeline A',
    'The main causal timeline where the Guardians were successfully deployed.',
    'active',
    now,
    now
  );
  console.log('✅ Timeline "Primary Timeline A" seeded.');

  // 3. Insert Characters
  const insertChar = db.prepare(`
    INSERT OR REPLACE INTO characters (id, universeId, name, description, traits, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  insertChar.run(
    'guardian_01',
    'protocol_guardian',
    'Guardian-01',
    'Heavy patrol unit designed for containment zone surveillance and protection.',
    JSON.stringify({ status: 'ACTIVE', firmware: 'v3.1', location: 'Sector 4' }),
    now,
    now
  );

  insertChar.run(
    'guardian_02',
    'protocol_guardian',
    'Guardian-02',
    'Mobile reconnaissance and threat assessment specialist unit.',
    JSON.stringify({ status: 'LOST', firmware: 'v3.1', location: 'Industrial Zone Node 17' }),
    now,
    now
  );
  console.log('✅ Characters (Guardian-01, Guardian-02) seeded.');

  // 4. Insert Events (Cases 144 to 148)
  const insertEvent = db.prepare(`
    INSERT OR REPLACE INTO events (id, universeId, name, description, timeline, status, traitsImpact, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const eventsList = [
    {
      id: 'case_144',
      name: 'CASE-144: Unauthorized Neighborhood Surveillance',
      description: 'Multiple residents report an unknown drone device continuously monitoring local street activity.',
      timeline: 'timeline_primary_a',
      status: 'READY',
      traitsImpact: JSON.stringify({ threatLevel: 4, assignedGuardian: 'Guardian-01', type: 'sideline' })
    },
    {
      id: 'case_145',
      name: 'CASE-145: Synthetic Voice Fraud Alert',
      description: 'Guardian network detects a massive flood of forged deepfake voice calls targeting community elders.',
      timeline: 'timeline_primary_a',
      status: 'READY',
      traitsImpact: JSON.stringify({ threatLevel: 6, assignedGuardian: 'Guardian-01', type: 'sideline' })
    },
    {
      id: 'case_146',
      name: 'CASE-146: Restricted Zone Access Attempt',
      description: 'An unverified human entity attempts breaching the security boundaries of Sector 4.',
      timeline: 'timeline_primary_a',
      status: 'READY',
      traitsImpact: JSON.stringify({ threatLevel: 7, assignedGuardian: 'Guardian-01', type: 'sideline' })
    },
    {
      id: 'case_147',
      name: 'CASE-147: Archive Corruption Detected',
      description: 'Internal database logs show unexplained corruption in historical containment archives.',
      timeline: 'timeline_primary_a',
      status: 'READY',
      traitsImpact: JSON.stringify({ threatLevel: 8, assignedGuardian: 'Guardian-01', type: 'worldview' })
    },
    {
      id: 'case_148',
      name: 'CASE-148: Guardian Signal Lost',
      description: 'Recon Specialist Guardian-02 stops responding. Last broadcast coordinates point to Industrial Zone Node 17.',
      timeline: 'timeline_primary_a',
      status: 'READY',
      traitsImpact: JSON.stringify({ threatLevel: 9, assignedGuardian: 'Guardian-02', type: 'mainline', sequenceIndex: 1 })
    }
  ];

  for (const ev of eventsList) {
    insertEvent.run(ev.id, 'protocol_guardian', ev.name, ev.description, ev.timeline, ev.status, ev.traitsImpact, now, now);
  }
  console.log('✅ Events (Cases 144-148) inserted successfully into queue.');
}

seed().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});

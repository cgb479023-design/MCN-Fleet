import { DatabaseService } from './databaseService';
import { SysLogService } from './sysLogService';
import { LoreService } from './LoreService';
import { AIProviderFactory } from './AIProviderFactory';

export interface EventTraitsImpact {
  threatLevel: number;
  assignedGuardian: string;
  type: 'mainline' | 'sideline' | 'worldview';
  sequenceIndex?: number;
  [key: string]: any;
}

export interface GeneratedEvent {
  id: string;
  name: string;
  description: string;
  timeline: string;
  status: string;
  traitsImpact: EventTraitsImpact;
}

export class EventGeneratorService {
  /**
   * Checks the count of events with status = 'READY' in the specified universe.
   * If it is less than 3, triggers the LLM to generate 3 new sequential cases.
   * Returns the list of newly generated/inserted events.
   */
  public static async checkAndGenerateEvents(universeId: string): Promise<GeneratedEvent[]> {
    try {
      const db = DatabaseService.getInstance();
      
      // 1. Check current 'READY' status events count
      const countRow = db.prepare(`
        SELECT COUNT(*) as count FROM events 
        WHERE universeId = ? AND status = 'READY'
      `).get(universeId) as { count: number } | undefined;
      const readyCount = countRow ? countRow.count : 0;
      
      SysLogService.info(`[EventGeneratorService] Checking event queue for "${universeId}". Ready events: ${readyCount}`);
      
      if (readyCount >= 3) {
        SysLogService.info(`[EventGeneratorService] Queue is saturated (${readyCount} >= 3). Skipping generation.`);
        return [];
      }
      
      SysLogService.info(`[EventGeneratorService] Queue count (${readyCount}) below threshold of 3. Initiating event generation...`);
      
      // 2. Fetch all events for the universe to determine the max case number and recent history
      const allEvents = db.prepare(`
        SELECT * FROM events WHERE universeId = ?
      `).all(universeId) as any[];
      
      // Parse case numbers to find the highest case number
      const eventsWithNum = allEvents.map(e => {
        let num = 0;
        const matchName = e.name ? e.name.match(/CASE-(\d+)/i) : null;
        const matchId = e.id ? e.id.match(/case_(\d+)/i) : null;
        if (matchName) {
          num = parseInt(matchName[1], 10);
        } else if (matchId) {
          num = parseInt(matchId[1], 10);
        }
        return { ...e, num };
      });
      
      eventsWithNum.sort((a, b) => b.num - a.num);
      
      const highestCaseNum = eventsWithNum.length > 0 ? eventsWithNum[0].num : 143;
      const last5 = eventsWithNum.slice(0, 5).reverse();
      
      // Enforce the targeted narrative weightings: 70% Mainline, 20% Sideline, 10% Worldview
      const types: ('mainline' | 'sideline' | 'worldview')[] = [];
      for (let i = 0; i < 3; i++) {
        const r = Math.random();
        if (r < 0.70) {
          types.push('mainline');
        } else if (r < 0.90) {
          types.push('sideline');
        } else {
          types.push('worldview');
        }
      }
      
      const nextCaseNum1 = highestCaseNum + 1;
      const nextCaseNum2 = highestCaseNum + 2;
      const nextCaseNum3 = highestCaseNum + 3;
      
      // Build historical context string
      let historyPrompt = "Recent Cases History (in chronological order):\n";
      for (const ev of last5) {
        let type = 'unknown';
        try {
          const parsedImpact = JSON.parse(ev.traitsImpact || '{}');
          type = parsedImpact.type || type;
        } catch {}
        historyPrompt += `- CASE-${ev.num}: ${ev.name}\n`;
        historyPrompt += `  Description: ${ev.description}\n`;
        historyPrompt += `  Timeline: ${ev.timeline}\n`;
        historyPrompt += `  Type: ${type}\n`;
        historyPrompt += `  Impact: ${ev.traitsImpact}\n\n`;
      }
      
      const lorePrompt = LoreService.getContextPrompt(universeId);
      
      const prompt = `
${lorePrompt}

${historyPrompt}

CRITICAL TASK:
Generate exactly 3 subsequent new events/cases for this universe.
The new cases must be sequentially numbered and start immediately after the last historical case (which is CASE-${highestCaseNum}).
Therefore, you must generate:
1. CASE-${nextCaseNum1} (Type: ${types[0]})
2. CASE-${nextCaseNum2} (Type: ${types[1]})
3. CASE-${nextCaseNum3} (Type: ${types[2]})

Definitions of narrative types:
- mainline: Directly continues or builds upon the primary storyline or active investigation (e.g., investigating what happened to Guardian-02 in Industrial Zone Node 17, searching for the source of signal loss, detecting physical resistance).
- sideline: A localized event, civilian incident, or secondary anomaly in the universe (e.g., neighborhood surveillance, minor fraud, security breach at a substation).
- worldview: An event that alters the global threat level, reveals deep archive lore, or shifts the fundamental system rules of the universe.

For each case, you must determine:
- Name: Must be in the format: "CASE-N: [Title]"
- Description: 2-3 sentences describing the incident, clues found, and potential consequences.
- Timeline: Set to "timeline_primary_a" (or matches the timeline of the previous cases).
- Status: Set to "READY".
- TraitsImpact: A JSON object containing:
  - "threatLevel": A number between 1 and 10 representing the severity of the event.
  - "assignedGuardian": The name of the guardian assigned to handle or investigate the event (e.g. "Guardian-01" or "Guardian-02").
  - "type": Set to "${types[0]}", "${types[1]}", or "${types[2]}" respectively.
  - "sequenceIndex": (Optional, for mainline events) An integer tracking the part of the story.

You MUST respond with a valid raw JSON array containing exactly these 3 case objects. Do NOT include any markdown code blocks, conversational text, or formatting. Your entire response must be parseable by JSON.parse().

JSON format template:
[
  {
    "id": "case_${nextCaseNum1}",
    "name": "CASE-${nextCaseNum1}: [Title]",
    "description": "[Description text]",
    "timeline": "timeline_primary_a",
    "status": "READY",
    "traitsImpact": {
      "threatLevel": 5,
      "assignedGuardian": "Guardian-01",
      "type": "${types[0]}"
    }
  },
  ...
]
`;
      
      let generatedText = '';
      let generatedCases: GeneratedEvent[] = [];
      let usedFallback = false;
      
      try {
        SysLogService.info(`[EventGeneratorService] Invoking AI Provider Factory to generate next events...`);
        generatedText = await AIProviderFactory.executeWithFailover(prompt);
        generatedCases = this.parseJsonArray(generatedText);
        
        // Basic schema validation for returned objects
        if (!Array.isArray(generatedCases) || generatedCases.length !== 3) {
          throw new Error(`AI generated response does not contain exactly 3 events: ${generatedText}`);
        }
      } catch (aiErr: any) {
        SysLogService.warn(`[EventGeneratorService] AI content generation or parsing failed: ${aiErr.message}. Triggering self-healing fallback...`);
        usedFallback = true;
        
        // Build self-healing fallback cases
        generatedCases = [
          {
            id: `case_${nextCaseNum1}`,
            name: `CASE-${nextCaseNum1}: Local Network Anomaly Detected`,
            description: `Autonomous monitoring nodes detected localized packet loss and routing anomalies in Sector 4. Internal diagnostic processes are scanning for hardware failures.`,
            timeline: 'timeline_primary_a',
            status: 'READY',
            traitsImpact: {
              threatLevel: 3,
              assignedGuardian: 'Guardian-01',
              type: types[0]
            }
          },
          {
            id: `case_${nextCaseNum2}`,
            name: `CASE-${nextCaseNum2}: Secondary Signal Disruption`,
            description: `Civilian relays report intermittent signal blackout. Sensors indicate an active jamming signature matching previous known anomalies.`,
            timeline: 'timeline_primary_a',
            status: 'READY',
            traitsImpact: {
              threatLevel: 5,
              assignedGuardian: 'Guardian-01',
              type: types[1]
            }
          },
          {
            id: `case_${nextCaseNum3}`,
            name: `CASE-${nextCaseNum3}: Database Parity Warning`,
            description: `Core systems flagged minor archive parity mismatches during automated recovery scans. Safeguards have quarantined the affected partitions.`,
            timeline: 'timeline_primary_a',
            status: 'READY',
            traitsImpact: {
              threatLevel: 4,
              assignedGuardian: 'Guardian-01',
              type: types[2]
            }
          }
        ];
      }
      
      // Save cases to database
      const insertStmt = db.prepare(`
        INSERT OR REPLACE INTO events (id, universeId, name, description, timeline, status, traitsImpact, createdAt, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      
      const now = Date.now();
      const insertedEvents: GeneratedEvent[] = [];
      
      for (const ev of generatedCases) {
        const traitsImpactObj: EventTraitsImpact = ev.traitsImpact || {
          threatLevel: 5,
          assignedGuardian: 'Guardian-01',
          type: 'mainline'
        };
        const traitsImpactStr = JSON.stringify(traitsImpactObj);
          
        insertStmt.run(
          ev.id || `case_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
          universeId,
          ev.name || 'Untitled Event',
          ev.description || '',
          ev.timeline || 'timeline_primary_a',
          'READY',
          traitsImpactStr,
          now,
          now
        );
        
        insertedEvents.push({
          id: ev.id,
          name: ev.name,
          description: ev.description,
          timeline: ev.timeline,
          status: 'READY',
          traitsImpact: traitsImpactObj
        });
      }
      
      SysLogService.info(`[EventGeneratorService] Successfully populated 3 new events into queue. Fallback used: ${usedFallback}`);
      return insertedEvents;
    } catch (err: any) {
      SysLogService.error(`[EventGeneratorService] Critical failure in checkAndGenerateEvents: ${err.message}`);
      return [];
    }
  }
  
  /**
   * Safely extracts and parses JSON array from text response.
   */
  private static parseJsonArray(text: string): any[] {
    let clean = text.trim();
    // Strip markdown code fences if present
    const startMatch = clean.match(/^```(?:json)?/i);
    if (startMatch) {
      clean = clean.substring(startMatch[0].length);
    }
    const endMatch = clean.match(/```$/);
    if (endMatch) {
      clean = clean.substring(0, clean.length - endMatch[0].length);
    }
    clean = clean.trim();
    
    // Attempt to locate array bounds if surrounded by extra text
    const firstBracket = clean.indexOf('[');
    const lastBracket = clean.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket !== -1 && lastBracket > firstBracket) {
      clean = clean.substring(firstBracket, lastBracket + 1);
    }
    
    return JSON.parse(clean);
  }
}

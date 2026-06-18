import { DatabaseService } from './databaseService';
import { SysLogService } from './sysLogService';
import { LoreService } from './LoreService';
import { AIProviderFactory } from './AIProviderFactory';
import { ViralProtocolSpec, RequiredAesthetic, AllowedConflictType } from './ViralProtocolValidator';

import { DailyPublishScheduler } from './DailyPublishScheduler';

export interface GeneratedEpisode {
  title: string;
  description: string;
  pinnedComment: string;
  videoPrompt: string;
  preferredPlatform: string;
  viralProtocol: ViralProtocolSpec;
}

export class EpisodeGeneratorService {
  /**
   * Consumes the highest priority READY event for a universe, formats narrative prompts
   * with Lore/Viral constraints, calls LLM, writes the generated manifest, and marks
   * the event as PROCESSED in an atomic transaction.
   * 
   * @param universeId The target universe ID
   * @param channelId Optional channel ID. If not provided, defaults to KAREN_AI or first active channel
   */
  public static async generateEpisodeFromQueue(universeId: string, channelId?: string): Promise<GeneratedEpisode | null> {
    const db = DatabaseService.getInstance();

    try {
      // 1. Poll the highest priority READY event (oldest row based on ROWID/Case order)
      const event = db.prepare(`
        SELECT * FROM events
        WHERE universeId = ? AND status = 'READY'
        ORDER BY ROWID ASC
        LIMIT 1
      `).get(universeId) as any;

      if (!event) {
        SysLogService.info(`[EpisodeGeneratorService] No READY events found in queue for universe "${universeId}".`);
        return null;
      }

      SysLogService.info(`[EpisodeGeneratorService] Found READY event for processing: ${event.id} | ${event.name}`);

      // Determine channelId to assign
      let assignedChannelId = channelId;
      if (!assignedChannelId) {
        const activeChannel = db.prepare("SELECT id FROM channels WHERE status = 'active' LIMIT 1").get() as any;
        assignedChannelId = activeChannel ? activeChannel.id : 'KAREN_AI';
      }

      // Parse traitsImpact from event
      let traitsImpactObj: any = {};
      try {
        traitsImpactObj = JSON.parse(event.traitsImpact || '{}');
      } catch {}

      // 2. Fetch lore constitution & characters
      const lorePrompt = LoreService.getContextPrompt(universeId);
      const characters = db.prepare('SELECT id, name FROM characters WHERE universeId = ?').all(universeId) as any[];

      // Resolve characterIds
      let matchedIds: string[] = [];
      const assignedGuardian = traitsImpactObj.assignedGuardian;
      if (assignedGuardian) {
        const matched = characters.find(c => 
          c.name.toLowerCase() === assignedGuardian.toLowerCase() || 
          c.id.toLowerCase() === assignedGuardian.toLowerCase()
        );
        if (matched) {
          matchedIds.push(matched.id);
        }
      }
      if (matchedIds.length === 0 && characters.length > 0) {
        matchedIds = [characters[0].id];
      }
      const characterIdsStr = JSON.stringify(matchedIds);

      // Determine next episodeNumber
      const epCountRow = db.prepare('SELECT COUNT(*) as count FROM manifests WHERE universeId = ?').get(universeId) as any;
      const episodeNumber = (epCountRow ? epCountRow.count : 0) + 1;

      // Calculate schedule slot & tag formats
      const slot = DailyPublishScheduler.nextSlot(db, assignedChannelId);
      const tagsStr = JSON.stringify(['Protocol Guardian', 'cctv footage', 'cyberpunk', 'sci-fi anomaly', 'AI fails', 'funny shorts']);
      const playlistsStr = JSON.stringify(['Protocol Guardian Chronicles']);
      const alteredContentStr = 'YES';

      // 3. Construct narrative and viral protocol prompts
      const aesthetic: RequiredAesthetic = traitsImpactObj.type === 'mainline' ? 'Smartphone vertical recording' : 'CCTV footage';
      const conflict: AllowedConflictType = traitsImpactObj.type === 'mainline' ? 'Human vs AI Robot' : 'Human vs Smart Device';

      const systemPrompt = `
${lorePrompt}

CRITICAL EVENT TO ADAPT:
Event ID: ${event.id}
Event Name: ${event.name}
Event Description: ${event.description}
Threat Level: ${traitsImpactObj.threatLevel}
Assigned Character/Guardian: ${assignedGuardian || 'None'}
Event Type: ${traitsImpactObj.type}

CRITICAL DIRECTIVES:
You are the Creative Director. Adapt the critical event described above into a high-retention vertical short video screenplay.
You must adhere to the 9-Second Golden Formula and 7-Point Viral Protocol constraints listed below:
1. Video hook: Starts at 0.0s, showing a clear, high-engagement hook action.
2. Pattern interrupt: Occurs exactly at 1.2s (e.g. screen warning, red flashing, audio chime).
3. Fast cuts: No single shot lasts longer than 2.5s.
4. Payoff: Slapstick karma, mechanical malfunction, or narrative anomaly resolution occurs between 4.5s and 7.5s.
5. Loop closure: The final frame must match the opening frame exactly for a seamless loop.
6. Total video duration: Must be exactly 8.9s.
7. Allowed aesthetic style: "${aesthetic}". Grainy, low-fi, photorealistic vertical capture.
8. Allowed conflict type: "${conflict}".
9. Required prompt terms: You MUST include the terms "generic adult", "unbranded", "seamless loop" or "final frame matches", "grainy" or "low-fi", and "photorealistic" in your videoPrompt.
10. Forbidden terms: Avoid police, cop, weapons, blood, gore, real brand names, children, and cinematic/studio lighting.

JSON FORMAT OUTPUT:
Your entire response must be a raw JSON object matching the following template. Do not include markdown code block syntax (like \`\`\`json) or conversational text.
{
  "title": "Wait! CASE-${episodeNumber}: [High-hook title]",
  "description": "[2-3 sentence context about the event and screenplay]",
  "pinnedComment": "[Engagement-bait question relative to the event]",
  "videoPrompt": "[Complete photorealistic screenplay description conforming to timeline constraints above]",
  "preferredPlatform": "geminigen",
  "viralProtocol": {
    "hookWindowSeconds": 0.8,
    "patternInterruptSecond": 1.2,
    "maxShotDurationSeconds": 2.5,
    "payoffStartSecond": 4.5,
    "payoffEndSecond": 7.5,
    "totalDurationSeconds": 8.9,
    "loopClosure": true,
    "requiredAesthetic": "${aesthetic}",
    "conflictType": "${conflict}"
  }
}
`;

      let episodeData: GeneratedEpisode;
      let usedFallback = false;

      try {
        SysLogService.info(`[EpisodeGeneratorService] Requesting LLM screenplay generation for ${event.id}...`);
        const rawResponse = await AIProviderFactory.executeWithFailover(systemPrompt);
        episodeData = this.parseJsonObject(rawResponse);

        // Basic sanity check
        if (!episodeData.title || !episodeData.videoPrompt) {
          throw new Error('LLM generated script is missing title or videoPrompt.');
        }
      } catch (aiErr: any) {
        SysLogService.warn(`[EpisodeGeneratorService] LLM generation failed: ${aiErr.message}. Employing fault-tolerant fallback...`);
        usedFallback = true;
        episodeData = {
          title: `Wait! CASE-${episodeNumber}: ${event.name}`,
          description: `A critical incident analysis in the Protocol Guardian universe. Investigation log: ${event.description}`,
          pinnedComment: `Stop! Did the loop capture the anomaly at Node 17? Drop your analysis below! 👇`,
          videoPrompt: `${aesthetic}, photorealistic grainy low-fi vertical recording. A generic adult shopper rudely hits an unbranded device at 0.0s. At 1.2s the screen flashes red with a harmless warning beep. Use fast cuts; no shot lasts over 2.5s. Between 4.5s and 7.5s, the machine sprays harmless foam onto the shopper jacket as slapstick instant karma. Total duration 8.9s. The final frame matches the opening frame for a seamless loop. CASE ATTACHMENT: ${event.name} - ${event.description}`,
          preferredPlatform: 'geminigen',
          viralProtocol: {
            hookWindowSeconds: 0.8,
            patternInterruptSecond: 1.2,
            maxShotDurationSeconds: 2.5,
            payoffStartSecond: 4.5,
            payoffEndSecond: 7.5,
            totalDurationSeconds: 8.9,
            loopClosure: true,
            requiredAesthetic: aesthetic,
            conflictType: conflict
          }
        };
      }

      // 4. Persistence and advance event status atomically inside a transaction
      const now = Date.now();
      const manifestId = `manifest_${now}_${Math.random().toString(36).substr(2, 5)}`;

      const insertManifest = db.prepare(`
        INSERT INTO manifests (
          id, channelId, title, description, pinnedComment, videoPrompt, status,
          universeId, eventId, characterIds, episodeNumber, canonical,
          preferredPlatform, scheduledDate, scheduledTime, scheduledAtUtc,
          tags, playlists, alteredContent, timestamp, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const updateEvent = db.prepare(`
        UPDATE events
        SET status = 'PROCESSED',
            updatedAt = ?
        WHERE id = ?
      `);

      const executeTx = db.transaction((mId, chanId, ep, nowMs) => {
        // Insert manifest with status = 'PLANNED'
        insertManifest.run(
          mId,
          chanId,
          ep.title,
          ep.description,
          ep.pinnedComment,
          ep.videoPrompt,
          'PLANNED',
          universeId,
          event.id,
          characterIdsStr,
          episodeNumber,
          1, // canonical = 1
          ep.preferredPlatform || 'geminigen',
          slot.scheduledDate,
          slot.scheduledTime,
          slot.scheduledAtUtc,
          tagsStr,
          playlistsStr,
          alteredContentStr,
          nowMs,
          nowMs
        );

        // Mark event as PROCESSED
        updateEvent.run(nowMs, event.id);
      });

      SysLogService.info(`[EpisodeGeneratorService] Committing transaction: Insert Manifest "${manifestId}" & Process Event "${event.id}"`);
      executeTx(manifestId, assignedChannelId, episodeData, now);

      SysLogService.info(`[EpisodeGeneratorService] Atomic transaction succeeded. Fallback used: ${usedFallback}`);
      return episodeData;
    } catch (err: any) {
      SysLogService.error(`[EpisodeGeneratorService] Critical error during episode generation: ${err.message}`);
      return null;
    }
  }

  /**
   * Safely parses JSON object from raw response text.
   */
  private static parseJsonObject(text: string): any {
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

    const firstBrace = clean.indexOf('{');
    const lastBrace = clean.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      clean = clean.substring(firstBrace, lastBrace + 1);
    }

    return JSON.parse(clean);
  }
}

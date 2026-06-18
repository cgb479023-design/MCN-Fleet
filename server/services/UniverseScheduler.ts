import { DatabaseService } from './databaseService';
import { SysLogService } from './sysLogService';
import { EventGeneratorService } from './EventGeneratorService';
import { EpisodeGeneratorService } from './EpisodeGeneratorService';

export class UniverseScheduler {
  /**
   * Cascade scheduling control entry point.
   * Scans active universes, ensures their event queues are replenished,
   * and schedules planned episodes.
   */
  public static async runCycle(): Promise<void> {
    try {
      const db = DatabaseService.getInstance();
      
      // 1. Pick Universe based on active timeline state
      const universeId = this.pickUniverse(db);
      if (!universeId) {
        SysLogService.info('[UniverseScheduler] No active universes with active timelines found. Skipping cycle.');
        return;
      }
      
      SysLogService.info(`[UniverseScheduler] Cascade scheduling initiated for universe: "${universeId}"`);
      
      // 2. Cascade: Create Event (Verify/Replenish event queue)
      await this.createEvent(universeId);
      
      // 3. Cascade: Create Episode (Consume READY event, write planned manifest, mark event processed)
      await this.createEpisode(universeId);
      
      SysLogService.info(`[UniverseScheduler] Cascade scheduling completed successfully for universe: "${universeId}"`);
    } catch (err: any) {
      SysLogService.error(`[UniverseScheduler] Critical failure during scheduling loop cycle: ${err.message}`);
    }
  }

  /**
   * pickUniverse: Selects an active universe from the database based on timeline activity.
   */
  public static pickUniverse(db: any): string | null {
    try {
      const activeTimelines = db.prepare(`
        SELECT DISTINCT universeId 
        FROM timelines 
        WHERE status = 'active'
      `).all() as Array<{ universeId: string }>;

      if (activeTimelines.length === 0) {
        // Fallback: Pick any universe if no active timelines exist
        const allUniverses = db.prepare('SELECT id FROM universes LIMIT 1').get() as { id: string } | undefined;
        return allUniverses ? allUniverses.id : null;
      }

      // Default to picking the first active universe
      return activeTimelines[0].universeId;
    } catch (err: any) {
      SysLogService.error(`[UniverseScheduler] Error picking universe: ${err.message}`);
      return null;
    }
  }

  /**
   * pickCharacter: Selects character IDs matching target traits or falls back to first character.
   */
  public static pickCharacter(universeId: string, eventTraits: { assignedGuardian?: string; [key: string]: any }): string[] {
    try {
      const db = DatabaseService.getInstance();
      const characters = db.prepare('SELECT id, name FROM characters WHERE universeId = ?').all(universeId) as Array<{ id: string; name: string }>;

      const matchedIds: string[] = [];
      const assigned = eventTraits.assignedGuardian;
      if (assigned) {
        const match = characters.find(c => 
          c.name.toLowerCase() === assigned.toLowerCase() || 
          c.id.toLowerCase() === assigned.toLowerCase()
        );
        if (match) {
          matchedIds.push(match.id);
        }
      }

      if (matchedIds.length === 0 && characters.length > 0) {
        matchedIds.push(characters[0].id);
      }
      return matchedIds;
    } catch (err: any) {
      SysLogService.error(`[UniverseScheduler] Error picking characters: ${err.message}`);
      return [];
    }
  }

  /**
   * createEvent: Calls the EventGeneratorService to populate the queue for the given universe.
   */
  public static async createEvent(universeId: string): Promise<void> {
    SysLogService.info(`[UniverseScheduler] createEvent() - Checking event queue for universe: "${universeId}"`);
    await EventGeneratorService.checkAndGenerateEvents(universeId);
  }

  /**
   * createEpisode: Calls the EpisodeGeneratorService to consume a READY event and draft a screenplay.
   */
  public static async createEpisode(universeId: string): Promise<void> {
    SysLogService.info(`[UniverseScheduler] createEpisode() - Resolving next episode screenplay for universe: "${universeId}"`);
    await EpisodeGeneratorService.generateEpisodeFromQueue(universeId);
  }
}

import { DatabaseService } from './databaseService';
import { SysLogService } from './sysLogService';

export interface UniverseLore {
  id: string;
  name: string;
  description: string;
  rules: string[];
  state: {
    threatLevel: string;
    anomaliesCount: number;
    openCasesCount: number;
    [key: string]: any;
  };
}

export interface CharacterLore {
  id: string;
  name: string;
  description: string;
  traits: Record<string, any>;
}

export class LoreService {
  /**
   * Fetches the baseline lore rules and current state for a universe.
   */
  public static getUniverseLore(universeId: string): UniverseLore | null {
    try {
      const db = DatabaseService.getInstance();
      const row = db.prepare('SELECT * FROM universes WHERE id = ?').get(universeId) as any;
      if (!row) return null;

      let rules: string[] = [];
      let state = { threatLevel: 'MODERATE', anomaliesCount: 0, openCasesCount: 0 };

      try {
        const parsed = JSON.parse(row.loreRules || '{}');
        rules = parsed.rules || [];
        state = parsed.state || state;
      } catch {}

      return {
        id: row.id,
        name: row.name,
        description: row.description,
        rules,
        state
      };
    } catch (err: any) {
      SysLogService.error(`[LoreService] Error fetching universe lore: ${err.message}`);
      return null;
    }
  }

  /**
   * Fetches all registered characters/entities in a universe.
   */
  public static getCharacters(universeId: string): CharacterLore[] {
    try {
      const db = DatabaseService.getInstance();
      const rows = db.prepare('SELECT * FROM characters WHERE universeId = ?').all(universeId) as any[];
      return rows.map(row => {
        let traits = {};
        try {
          traits = JSON.parse(row.traits || '{}');
        } catch {}
        return {
          id: row.id,
          name: row.name,
          description: row.description,
          traits
        };
      });
    } catch (err: any) {
      SysLogService.error(`[LoreService] Error fetching characters: ${err.message}`);
      return [];
    }
  }

  /**
   * Generates a strict system prompt segment to enforce lore rules and character traits.
   */
  public static getContextPrompt(universeId: string): string {
    const lore = this.getUniverseLore(universeId);
    if (!lore) return '';

    const characters = this.getCharacters(universeId);

    let prompt = `\n=== LORE ENGINE ABSOLUTE DIRECTIVE & WORLDVIEW ===\n`;
    prompt += `Universe: ${lore.name}\n`;
    prompt += `Universe Description: ${lore.description}\n`;
    prompt += `Current World State:\n`;
    prompt += `- Threat Level: ${lore.state.threatLevel}\n`;
    prompt += `- Anomalies Count: ${lore.state.anomaliesCount}\n`;
    prompt += `- Open Cases Count: ${lore.state.openCasesCount}\n\n`;

    prompt += `Lore Constitutional Rules:\n`;
    lore.rules.forEach((rule, idx) => {
      prompt += `${idx + 1}. [CONSTITUTIONAL RULE] ${rule}\n`;
    });
    prompt += `\n`;

    if (characters.length > 0) {
      prompt += `Active Characters & Entities:\n`;
      characters.forEach(char => {
        prompt += `- Character Name: ${char.name} (ID: ${char.id})\n`;
        prompt += `  Description: ${char.description}\n`;
        prompt += `  Traits / Attributes: ${JSON.stringify(char.traits)}\n`;
      });
      prompt += `\n`;
    }

    prompt += `CRITICAL DIRECTIVE: You MUST respect the world description, character profiles, and lore constitutional rules listed above. You must never violate or change these rules. Delineating characters from their established traits or behavior patterns constitutes a severe structural deviation.\n`;
    prompt += `=================================================\n`;

    return prompt;
  }

  /**
   * Dynamically mutates the universe lore state in the SQLite database based on event impacts.
   */
  public static updateUniverseState(universeId: string, eventImpact: Record<string, any>): boolean {
    try {
      const db = DatabaseService.getInstance();
      const lore = this.getUniverseLore(universeId);
      if (!lore) return false;

      // Merge new state values
      const updatedState = {
        ...lore.state,
        ...eventImpact
      };

      const updatedLoreRules = JSON.stringify({
        rules: lore.rules,
        state: updatedState
      });

      db.prepare(`
        UPDATE universes
        SET loreRules = ?,
            updatedAt = ?
        WHERE id = ?
      `).run(updatedLoreRules, Date.now(), universeId);

      SysLogService.info(`[LoreService] Updated state for universe "${universeId}": ${JSON.stringify(eventImpact)}`);
      return true;
    } catch (err: any) {
      SysLogService.error(`[LoreService] Failed to update universe state: ${err.message}`);
      return false;
    }
  }
}

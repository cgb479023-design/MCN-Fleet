import { SysLogService } from './sysLogService';

export class ResponseParser {
  public parse(rawText: string): any {
    SysLogService.info('[ResponseParser] Initiating Data Tear and Cleanse...');
    
    try {
      const sanitizedText = rawText.trim().replace(/\u200B/g, '');

      const hasHook = this.validateHook(sanitizedText);
      if (!hasHook) {
        throw new Error('[QualityGate] IPE Hook Check Failed. Content lacks physical engagement triggers.');
      }

      const jsonMatch = sanitizedText.match(/```json\n([\s\S]*?)\n```/) || sanitizedText.match(/\{[\s\S]*\}/);
      
      if (jsonMatch) {
        try {
          const parsedJson = JSON.parse(jsonMatch[1] || jsonMatch[0]);
          return {
            type: 'structured',
            content: parsedJson,
            raw: sanitizedText
          };
        } catch (e: any) {
          SysLogService.warn('[ResponseParser] Failed to parse extracted JSON. Falling back to raw text.', { error: e.message, rawText: jsonMatch[0] });
        }
      }

      return {
        type: 'text',
        content: this.extractSections(sanitizedText),
        raw: sanitizedText
      };
    } catch (error: any) {
      SysLogService.error('[ResponseParser] Error during parsing', { error: error.message, rawText });
      throw error;
    }
  }

  private validateHook(text: string): boolean {
    try {
      const firstSentence = text.split(/[.!?]/)[0].toLowerCase();
      const hookKeywords = ['discover', 'secret', 'how to', 'why', 'stop', 'look', 'listen', 'warning'];
      
      if (text.startsWith('{') || text.startsWith('```json')) {
        return true; 
      }

      return hookKeywords.some(keyword => firstSentence.includes(keyword)) || firstSentence.length > 10;
    } catch (error: any) {
      SysLogService.error('[ResponseParser] Error during hook validation', { error: error.message });
      return false;
    }
  }

  private extractSections(text: string): Record<string, string> {
    try {
      const sections: Record<string, string> = {};
      const lines = text.split('\n');
      let currentHeader = 'body';
      let currentContent: string[] = [];

      for (const line of lines) {
        const headerMatch = line.match(/^###?\s+(.*)/);
        if (headerMatch) {
          if (currentContent.length > 0) {
            sections[currentHeader] = currentContent.join('\n').trim();
          }
          currentHeader = headerMatch[1].toLowerCase().replace(/\s+/g, '_');
          currentContent = [];
        } else {
          currentContent.push(line);
        }
      }

      if (currentContent.length > 0) {
        sections[currentHeader] = currentContent.join('\n').trim();
      }

      return sections;
    } catch (error: any) {
      SysLogService.error('[ResponseParser] Error extracting sections', { error: error.message });
      return { body: text };
    }
  }
}

import { SysLogService } from './sysLogService';

type ParsedShape =
  | { type: 'structured'; content: Record<string, any>; raw: string; method?: string }
  | { type: 'text'; content: Record<string, string>; raw: string; method?: string };

export class ResponseParser {
  public parse(rawText: string): ParsedShape {
    SysLogService.info('[ResponseParser] Initiating Data Tear and Cleanse...');

    try {
      const sanitizedText = this.sanitizeRawText(rawText);

      const hasHook = this.validateHook(sanitizedText);
      if (!hasHook) {
        throw new Error('[QualityGate] IPE Hook Check Failed. Content lacks physical engagement triggers.');
      }

      const structured = this.parseStructuredContent(sanitizedText);
      if (structured) {
        return structured;
      }

      return {
        type: 'text',
        content: this.extractSections(sanitizedText),
        raw: sanitizedText,
        method: 'section-fallback'
      };
    } catch (error: any) {
      SysLogService.error('[ResponseParser] Error during parsing', { error: error.message, rawText });
      throw error;
    }
  }

  private sanitizeRawText(text: string): string {
    return String(text || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .trim();
  }

  private parseStructuredContent(rawText: string): ParsedShape | null {
    const strategies = [
      () => this.tryDirectParse(rawText),
      () => this.tryCodeBlockExtraction(rawText),
      () => this.tryOutermostBraces(rawText),
      () => this.tryCleanupExtraction(rawText),
      () => this.tryPartialPlanExtraction(rawText)
    ];

    for (const strategy of strategies) {
      const result = strategy();
      if (!result) continue;

      const normalized = this.normalizeStructuredContent(result.content);
      SysLogService.info(`[ResponseParser] Structured parse succeeded via ${result.method}.`);
      return {
        type: 'structured',
        content: normalized,
        raw: rawText,
        method: result.method
      };
    }

    return null;
  }

  private tryDirectParse(text: string): { content: Record<string, any>; method: string } | null {
    try {
      const parsed = JSON.parse(text);
      return this.asStructured(parsed, 'direct');
    } catch {
      return null;
    }
  }

  private tryCodeBlockExtraction(text: string): { content: Record<string, any>; method: string } | null {
    const codeBlockMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (!codeBlockMatch?.[1]) return null;

    try {
      const parsed = JSON.parse(codeBlockMatch[1].trim());
      return this.asStructured(parsed, 'codeblock');
    } catch (error: any) {
      SysLogService.warn('[ResponseParser] Code block parse failed.', { error: error.message });
      return null;
    }
  }

  private tryOutermostBraces(text: string): { content: Record<string, any>; method: string } | null {
    let depth = 0;
    let start = -1;
    let end = -1;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (char === '{') {
        if (depth === 0) start = i;
        depth += 1;
      } else if (char === '}') {
        depth -= 1;
        if (depth === 0 && start !== -1) {
          end = i;
          break;
        }
      }
    }

    if (start === -1 || end === -1) return null;

    const candidate = text.slice(start, end + 1);
    try {
      const parsed = JSON.parse(candidate);
      return this.asStructured(parsed, 'outermost-braces');
    } catch {
      const repaired = this.fixCommonJsonIssues(candidate);
      try {
        const parsed = JSON.parse(repaired);
        return this.asStructured(parsed, 'outermost-fixed');
      } catch (error: any) {
        SysLogService.warn('[ResponseParser] Outermost JSON parse failed after repair.', { error: error.message });
        return null;
      }
    }
  }

  private tryCleanupExtraction(text: string): { content: Record<string, any>; method: string } | null {
    const cleaned = text
      .replace(/```json/gi, '')
      .replace(/```/g, '')
      .replace(/^\s*here['’]?s your.*?:\s*/i, '')
      .replace(/^\s*based on.*?:\s*/i, '')
      .trim();

    return this.tryOutermostBraces(cleaned)
      ?? this.tryDirectParse(cleaned)
      ?? null;
  }

  private tryPartialPlanExtraction(text: string): { content: Record<string, any>; method: string } | null {
    const partial: Record<string, any> = {};

    const title = text.match(/["']title["']\s*:\s*["']([^"']+)["']/i)?.[1];
    const description = text.match(/["']description["']\s*:\s*["']([\s\S]*?)["']\s*,/i)?.[1];
    const pinnedComment = text.match(/["']pinnedComment["']\s*:\s*["']([\s\S]*?)["']\s*,/i)?.[1];
    const videoPrompt = text.match(/["']videoPrompt["']\s*:\s*["']([\s\S]*?)["']\s*(?:,|})/i)?.[1];
    const scheduledDate = text.match(/["']scheduledDate["']\s*:\s*["']([^"']+)["']/i)?.[1];
    const scheduledTime = text.match(/["']scheduledTime["']\s*:\s*["']([^"']+)["']/i)?.[1];

    if (title) partial.title = title;
    if (description) partial.description = description;
    if (pinnedComment) partial.pinnedComment = pinnedComment;
    if (videoPrompt) partial.videoPrompt = videoPrompt;
    if (scheduledDate) partial.scheduledDate = scheduledDate;
    if (scheduledTime) partial.scheduledTime = scheduledTime;

    return Object.keys(partial).length > 0 ? { content: partial, method: 'partial-extraction' } : null;
  }

  private asStructured(parsed: any, method: string): { content: Record<string, any>; method: string } | null {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return { content: parsed as Record<string, any>, method };
  }

  private normalizeStructuredContent(content: Record<string, any>): Record<string, any> {
    const normalized: Record<string, any> = { ...content };
    const stringFields = ['title', 'description', 'pinnedComment', 'videoPrompt', 'viralData', 'scheduledDate', 'scheduledTime'];

    for (const field of stringFields) {
      if (typeof normalized[field] === 'string') {
        normalized[field] = this.sanitizeStringField(normalized[field], field === 'description' || field === 'videoPrompt');
      }
    }

    if (typeof normalized.scheduledDate === 'string' && !/^\d{4}-\d{2}-\d{2}$/.test(normalized.scheduledDate)) {
      normalized.scheduledDate = null;
    }

    if (typeof normalized.scheduledTime === 'string') {
      normalized.scheduledTime = normalized.scheduledTime.trim();
      if (!normalized.scheduledTime) {
        normalized.scheduledTime = null;
      }
    }

    return normalized;
  }

  private sanitizeStringField(value: string, preserveParagraphs: boolean): string {
    const cleaned = value.replace(/[\x00-\x1F\x7F]/g, '');
    return preserveParagraphs
      ? cleaned.replace(/[ \t]+/g, ' ').trim()
      : cleaned.replace(/\s+/g, ' ').trim();
  }

  private fixCommonJsonIssues(jsonStr: string): string {
    let fixed = jsonStr;

    fixed = fixed.replace(/,(\s*[}\]])/g, '$1');

    if (!fixed.includes('"') && fixed.includes("'")) {
      fixed = fixed.replace(/'/g, '"');
    }

    fixed = fixed.replace(/(\{|,)\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":');
    fixed = fixed.replace(/(")\s*\n\s*(")/g, '$1,\n$2');
    fixed = fixed.replace(/(\})\s*\n\s*(\{)/g, '$1,\n$2');
    fixed = fixed.replace(/("[^"]*")\s*\n\s*("[^"]+"\s*:)/g, '$1,\n$2');
    fixed = fixed.replace(/(\d+)\s*\n\s*("[^"]+"\s*:)/g, '$1,\n$2');
    fixed = fixed.replace(/(true|false|null)\s*\n\s*("[^"]+"\s*:)/gi, '$1,\n$2');
    fixed = fixed.replace(/([}\]])\s*\n\s*("[^"]+"\s*:)/g, '$1,\n$2');
    fixed = fixed.replace(/("[^"]*")\s{2,}("[^"]+"\s*:)/g, '$1, $2');
    fixed = fixed.replace(/(\})\s+(\{)/g, '$1, $2');
    fixed = fixed.replace(/(\])\s+(\[)/g, '$1, $2');
    fixed = fixed.replace(/::/g, ':');
    fixed = fixed.replace(/[\u200B-\u200D\uFEFF]/g, '');

    const quoteCount = (fixed.match(/"/g) || []).length;
    if (quoteCount % 2 !== 0) {
      fixed = fixed.replace(/("[^"]*)\n\s*}/g, '$1"\n}');
      fixed = fixed.replace(/("[^"]*)\n\s*]/g, '$1"\n]');
    }

    return fixed;
  }

  private validateHook(text: string): boolean {
    try {
      const firstSentence = text.split(/[.!?]/)[0].toLowerCase();
      const hookKeywords = ['discover', 'secret', 'how to', 'why', 'stop', 'look', 'listen', 'warning', 'wait'];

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

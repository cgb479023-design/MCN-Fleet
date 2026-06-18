export interface ViralMetadataInput {
  title?: string;
  description?: string;
  tags?: unknown;
  pinnedComment?: string;
  videoPrompt?: string;
  trendKeywords?: string[];
}

export interface ViralMetadataResult {
  title: string;
  description: string;
  tags: string[];
  pinnedComment: string;
  videoPrompt: string;
  viralityAnalysis: {
    score: number;
    status: 'Medium' | 'High' | 'Viral';
    insights: string[];
  };
}

export class ViralMetadataTemplateService {
  private static readonly baseTags = ['Karen vs AI', 'instant karma', 'cctv footage', 'AI fails', 'funny shorts', 'justice'];
  private static readonly hookWords = ['Wait for it', 'caught', 'instant karma', 'AI snaps back', 'CCTV moment'];

  public static enhance(input: ViralMetadataInput): ViralMetadataResult {
    const keywords = this.normalizeKeywords(input.trendKeywords);
    const tags = this.mergeTags(input.tags, keywords);
    const topic = this.pickTopic(input.title, input.videoPrompt, keywords);
    const title = this.buildTitle(input.title, topic);
    const description = this.buildDescription(input.description, topic, tags);
    const pinnedComment = this.buildPinnedComment(input.pinnedComment, topic);
    const videoPrompt = this.buildVideoPrompt(input.videoPrompt, topic, keywords);

    return {
      title,
      description,
      tags,
      pinnedComment,
      videoPrompt,
      viralityAnalysis: this.analyze(title, description, tags, keywords)
    };
  }

  private static normalizeKeywords(values?: string[]): string[] {
    if (!Array.isArray(values)) return [];
    return [...new Set(values.map(value => String(value).replace(/^#/, '').trim()).filter(Boolean))].slice(0, 6);
  }

  private static mergeTags(rawTags: unknown, trendKeywords: string[]): string[] {
    const dynamic = Array.isArray(rawTags)
      ? rawTags
      : typeof rawTags === 'string'
        ? rawTags.split(',')
        : [];

    return [...new Set([
      ...this.baseTags,
      ...trendKeywords,
      ...dynamic.map(item => String(item).replace(/^#/, '').trim()).filter(Boolean)
    ])].slice(0, 12);
  }

  private static pickTopic(title?: string, videoPrompt?: string, trendKeywords: string[] = []): string {
    if (trendKeywords.length > 0) return trendKeywords[0];
    const source = String(title || videoPrompt || 'AI checkout instant karma').replace(/\s+/g, ' ').trim();
    return source.length > 48 ? source.slice(0, 48).trim() : source;
  }

  private static buildTitle(title: string | undefined, topic: string): string {
    const normalized = String(title || '').replace(/\s+/g, ' ').trim();
    const candidate = normalized || `${this.hookWords[0]}... ${topic}`;
    const hasHook = this.hookWords.some(word => candidate.toLowerCase().includes(word.toLowerCase())) || /wait|caught|instant|karma|ai|fail/i.test(candidate);
    const withHook = hasHook ? candidate : `Wait for it... ${candidate}`;
    const withEmoji = /[\u{1F300}-\u{1FAFF}]/u.test(withHook) ? withHook : `${withHook} !`;
    return withEmoji.length <= 79 ? withEmoji : withEmoji.slice(0, 79).trim();
  }

  private static buildDescription(description: string | undefined, topic: string, tags: string[]): string {
    const hook = String(description || `A synthetic CCTV-style short captures ${topic} turning into instant AI karma.`)
      .replace(/Subscribe or you're next[\s\S]*$/i, '')
      .replace(/AI-generated satire comedy[\s\S]*$/i, '')
      .trim();
    const hashtags = tags.slice(0, 3).map(tag => `#${tag.replace(/[^a-zA-Z0-9]+/g, '')}`).join(' ');

    return [
      hook,
      "Subscribe or you're next",
      hashtags,
      'AI-generated satire comedy. Altered/synthetic content.'
    ].filter(Boolean).join('\n\n');
  }

  private static buildPinnedComment(comment: string | undefined, topic: string): string {
    const normalized = String(comment || '').trim();
    if (normalized) return normalized;
    return `Did the AI go too far on ${topic}? Comment your verdict.`;
  }

  private static buildVideoPrompt(videoPrompt: string | undefined, topic: string, keywords: string[]): string {
    const normalized = String(videoPrompt || '').trim();
    if (normalized && keywords.length === 0) return normalized;
    const trendLine = keywords.length > 0 ? ` Trend signals: ${keywords.join(', ')}.` : '';
    return `${normalized || `Create a 9:16 synthetic CCTV-style instant karma short about ${topic}.`}${trendLine}`.trim();
  }

  private static analyze(title: string, description: string, tags: string[], keywords: string[]): ViralMetadataResult['viralityAnalysis'] {
    const hookScore = /wait|caught|instant|karma|shocking|ai|fail/i.test(title) ? 30 : 10;
    const trendScore = Math.min(30, keywords.length * 5);
    const tagScore = Math.min(20, tags.length * 2);
    const disclosureScore = /altered|synthetic|ai-generated/i.test(description) ? 20 : 0;
    const score = Math.min(100, hookScore + trendScore + tagScore + disclosureScore);
    const status = score >= 85 ? 'Viral' : score >= 70 ? 'High' : 'Medium';

    return {
      score,
      status,
      insights: [
        `Hook strength: ${hookScore}/30`,
        `Trend alignment: ${trendScore}/30`,
        `Tag coverage: ${tagScore}/20`,
        `Synthetic disclosure: ${disclosureScore}/20`
      ]
    };
  }
}

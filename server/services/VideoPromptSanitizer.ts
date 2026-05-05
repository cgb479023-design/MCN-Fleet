import { SysLogService } from './sysLogService';

type ReplacementRule = {
  pattern: RegExp;
  replacement: string;
};

const SENSITIVE_PATTERNS: ReplacementRule[] = [
  { pattern: /\b(celebrity|celebrities|famous|star|superstar|celeb)\b/gi, replacement: 'person' },
  { pattern: /\b(actor|actress|singer|musician|rapper|dj)\b/gi, replacement: 'performer' },
  { pattern: /\b(president|politician|senator|governor|mayor|minister)\b/gi, replacement: 'official' },
  { pattern: /\b(athlete|player|champion|olympian)\b/gi, replacement: 'competitor' },
  { pattern: /\b(influencer|youtuber|tiktoker|streamer)\b/gi, replacement: 'content creator' },
  { pattern: /\b(karen|chad|kyle|becky|kevin)\b/gi, replacement: 'customer' },

  { pattern: /\bmark\s+bobl\b/gi, replacement: 'the analyst' },
  { pattern: /\b(himself|herself|themselves)\s+from\s+\d+\s+years?\s+ago\b/gi, replacement: 'in an old photo' },
  { pattern: /\bfrom\s+\d+\s+years?\s+ago\b/gi, replacement: 'in the past' },
  { pattern: /\b\d+\s+years?\s+(ago|younger|older)\b/gi, replacement: 'previously' },
  { pattern: /\b[A-Z][a-z]+\s+[A-Z][a-z]+\s+(himself|herself|themselves)\b/gi, replacement: 'the person themselves' },
  { pattern: /\b(pixelated|blurred|goofy)\s+(picture|photo|image)\s+of\s+[A-Z][a-z]+/gi, replacement: 'stylized image' },

  { pattern: /\b(child|children|kid|kids|baby|babies|infant|toddler|minor|minors)\b/gi, replacement: 'adult' },
  { pattern: /\b(boy|girl|teen|teenager|adolescent|youth|juvenile)\b/gi, replacement: 'adult' },
  { pattern: /\b(school|playground|daycare|nursery|kindergarten)\b/gi, replacement: 'workplace' },
  { pattern: /\b(\d+)[\s-]?(year|yr)[\s-]?old\b/gi, replacement: 'adult' },

  { pattern: /\b(dead|death|die|died|dying|kill|killed|killing|murder|murdered)s?\b/gi, replacement: 'incident' },
  { pattern: /\b(fall(?:s|ing)?)\s+(hard|badly|down|off|from)/gi, replacement: 'stumble comically' },
  { pattern: /\b(crash(?:es|ed|ing)?)\b/gi, replacement: 'bump' },
  { pattern: /\b(accident(?:s)?)\b/gi, replacement: 'mishap' },
  { pattern: /\b(injur(?:e|ed|y|ies))\b/gi, replacement: 'inconvenience' },
  { pattern: /\b(hurt(?:s|ing)?)\b/gi, replacement: 'embarrass' },
  { pattern: /\b(pain(?:ful)?)\b/gi, replacement: 'surprised' },
  { pattern: /\b(hit(?:s|ting)?)\s+(head|face|body)/gi, replacement: 'bumps into' },

  { pattern: /\b(gun|weapon|shoot|shooting|rifle|pistol|knife|sword|firearm|gunshot)s?\b/gi, replacement: 'equipment' },
  { pattern: /\b(blood|bleeding|bleed|gore|gory|bloody)\b/gi, replacement: 'spill' },
  { pattern: /\b(explod(?:e|es|ed|ing)|explosion|bomb|blast|detonate)s?\b/gi, replacement: 'burst' },
  { pattern: /\b(terror|terrorist|terrorism|attack(?:s|ed|ing)?)\b/gi, replacement: 'event' },
  { pattern: /\b(fight(?:s|ing)?|assault(?:s|ed)?|beat(?:s|ing)?|punch(?:es|ed)?|kick(?:s|ed)?|slap(?:s|ped)?)\b/gi, replacement: 'interaction' },
  { pattern: /\b(suicide|self-harm|self harm|cutting)\b/gi, replacement: 'crisis' },
  { pattern: /\b(terrif(?:y|ied|ying)|fear(?:ful)?|scared|horror|horrif(?:y|ied|ying))\b/gi, replacement: 'surprised' },
  { pattern: /\b(dangerous|risky|deadly|fatal|lethal)\b/gi, replacement: 'unexpected' },
  { pattern: /\b(drug|narcotic|cocaine|heroin|meth|marijuana|weed|alcohol|drunk|intoxicated)s?\b/gi, replacement: 'substance' },
  { pattern: /\b(porn|sexual|explicit|nude|naked|sex|erotic)\b/gi, replacement: 'adult' },
  { pattern: /\b(hate|racist|racism|discrimination|nazi|fascist)\b/gi, replacement: 'controversial' },
  { pattern: /\b(red wine|red juice|ketchup splatter|tomato sauce splash|blood red)\b/gi, replacement: 'colorful drink' }
];

export class VideoPromptSanitizer {
  public static toRenderPrompt(prompt: string, context: string = 'video-gen'): string {
    if (!prompt) return prompt;

    const withoutControlBlocks = String(prompt)
      .replace(/\[SOURCE_GENE[^\]]*]\s*[\s\S]*?(?=\s*\[(?:RETENTION_GENOME|FAILURE_IMMUNITY)\]|$)/gi, ' ')
      .replace(/\[RETENTION_GENOME]\s*[\s\S]*?(?=\s*\[FAILURE_IMMUNITY]|$)/gi, ' ')
      .replace(/\[FAILURE_IMMUNITY]\s*[\s\S]*$/gi, ' ')
      .replace(/\[[A-Z_]+[^\]]*]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const compact = withoutControlBlocks || prompt;
    const clipped = compact.length > 520
      ? `${compact.slice(0, 517).replace(/\s+\S*$/, '')}.`
      : compact;

    if (clipped !== prompt) {
      SysLogService.info(`[VideoPromptSanitizer] Render prompt extracted for ${context}.`, {
        originalLength: prompt.length,
        renderLength: clipped.length
      });
    }

    return this.sanitize(clipped, context);
  }

  public static sanitize(prompt: string, context: string = 'video-gen'): string {
    if (!prompt) return prompt;

    let sanitized = String(prompt);
    for (const { pattern, replacement } of SENSITIVE_PATTERNS) {
      sanitized = sanitized.replace(pattern, replacement);
    }

    sanitized = sanitized
      .replace(/dead/gi, 'incident')
      .replace(/head\s+hits?/gi, 'bumps into')
      .replace(/\bkid\b/gi, 'adult')
      .replace(/\bchild\b/gi, 'adult')
      .replace(/\s+/g, ' ')
      .trim();

    if (sanitized !== prompt) {
      SysLogService.info(`[VideoPromptSanitizer] Prompt sanitized for ${context}.`, {
        originalLength: prompt.length,
        sanitizedLength: sanitized.length
      });
    }

    return sanitized;
  }
}

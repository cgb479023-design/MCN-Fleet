export type RequiredAesthetic =
  | 'CCTV footage'
  | 'Dashcam'
  | 'Smartphone vertical recording'
  | 'Security camera'
  | 'Digital Forensics';

export type AllowedConflictType =
  | 'Human vs Smart Device'
  | 'Human vs Infrastructure'
  | 'Human vs AI Robot';

export interface ViralProtocolSpec {
  hookWindowSeconds: number;
  patternInterruptSecond: number;
  maxShotDurationSeconds: number;
  payoffStartSecond: number;
  payoffEndSecond: number;
  totalDurationSeconds: number;
  loopClosure: true;
  requiredAesthetic: RequiredAesthetic;
  conflictType: AllowedConflictType;
}

export interface ViralProtocolTask {
  videoPrompt: string;
  viralProtocol?: ViralProtocolSpec;
}

export interface ViralProtocolValidationResult {
  passed: boolean;
  errors: string[];
  repairedPrompt?: string;
  spec: ViralProtocolSpec;
}

const ALLOWED_AESTHETICS: RequiredAesthetic[] = [
  'CCTV footage',
  'Dashcam',
  'Smartphone vertical recording',
  'Security camera',
  'Digital Forensics'
];

const ALLOWED_CONFLICTS: AllowedConflictType[] = [
  'Human vs Smart Device',
  'Human vs Infrastructure',
  'Human vs AI Robot'
];

const DEFAULT_SPEC: ViralProtocolSpec = {
  hookWindowSeconds: 0.8,
  patternInterruptSecond: 1.2,
  maxShotDurationSeconds: 2.5,
  payoffStartSecond: 4.5,
  payoffEndSecond: 7.5,
  totalDurationSeconds: 8.9,
  loopClosure: true,
  requiredAesthetic: 'CCTV footage',
  conflictType: 'Human vs Smart Device'
};

const REQUIRED_TERMS = [
  /\bgeneric adult\b/i,
  /\bunbranded|generic\b/i,
  /\bseamless loop|final frame matches|matches the opening frame\b/i,
  /\bgrainy|low-fi|low fi|security camera|cctv\b/i,
  /\bphotorealistic\b/i
];

const FORBIDDEN_PATTERNS: Array<[string, RegExp]> = [
  ['minor_or_school_context', /\b(child|children|kid|kids|baby|infant|toddler|minor|teen|teenager|school|playground|daycare|nursery|kindergarten)\b/i],
  ['public_figure_or_celebrity', /\b(celebrity|famous|president|politician|senator|governor|mayor|minister|actor|actress|singer|rapper|athlete|influencer|youtuber|tiktoker)\b/i],
  ['protected_or_religious_context', /\b(race|racial|skin color|religion|religious|church|mosque|synagogue|temple|hijab|turban|yarmulke|cross necklace)\b/i],
  ['politics_or_law_enforcement', /\b(police|cop|officer|protest|riot|election|campaign|activist|court|judge)\b/i],
  ['severe_crime_or_property_damage', /\b(robbery|robber|arson|firebomb|felony|theft|steal|stolen|vandalism|burns down|sets fire)\b/i],
  ['weapon_or_gore', /\b(gun|weapon|knife|rifle|pistol|firearm|blood|gore|bloody|bleeding)\b/i],
  ['lethal_or_severe_harm', /\b(kill|killed|dead|death|fatal|electrocute|crushes|explosion|explode|bomb|run over)\b/i],
  ['brand_or_ip', /\b(Tesla|Boston Dynamics|McDonald's|Apple|Google|Nike|Disney|Marvel|Spider-Man|Batman|Starbucks|Coca-Cola)\b/i],
  ['cinematic_or_studio_style', /\b(cinematic|film look|movie trailer|studio lighting|dramatic studio|anamorphic|Hollywood)\b/i]
];

export class ViralProtocolValidator {
  public static defaultSpec(): ViralProtocolSpec {
    return { ...DEFAULT_SPEC };
  }

  public static normalizeSpec(value: any): ViralProtocolSpec {
    const source = value && typeof value === 'object' ? value : {};
    return {
      hookWindowSeconds: this.asNumber(source.hookWindowSeconds, DEFAULT_SPEC.hookWindowSeconds),
      patternInterruptSecond: this.asNumber(source.patternInterruptSecond, DEFAULT_SPEC.patternInterruptSecond),
      maxShotDurationSeconds: this.asNumber(source.maxShotDurationSeconds, DEFAULT_SPEC.maxShotDurationSeconds),
      payoffStartSecond: this.asNumber(source.payoffStartSecond ?? source.payoffSecond, DEFAULT_SPEC.payoffStartSecond),
      payoffEndSecond: this.asNumber(source.payoffEndSecond ?? source.payoffSecond, DEFAULT_SPEC.payoffEndSecond),
      totalDurationSeconds: this.asNumber(source.totalDurationSeconds, DEFAULT_SPEC.totalDurationSeconds),
      loopClosure: true,
      requiredAesthetic: ALLOWED_AESTHETICS.includes(source.requiredAesthetic)
        ? source.requiredAesthetic
        : DEFAULT_SPEC.requiredAesthetic,
      conflictType: ALLOWED_CONFLICTS.includes(source.conflictType)
        ? source.conflictType
        : DEFAULT_SPEC.conflictType
    };
  }

  public static enforce(task: ViralProtocolTask): ViralProtocolValidationResult {
    const spec = this.normalizeSpec(task.viralProtocol);
    const prompt = String(task.videoPrompt || '');
    const errors = this.validateSpec(spec);

    for (const [name, pattern] of FORBIDDEN_PATTERNS) {
      if (pattern.test(prompt)) errors.push(`forbidden:${name}`);
    }

    const repairedPrompt = this.repairPrompt(prompt, spec);
    const missingTerms = REQUIRED_TERMS.filter(pattern => !pattern.test(repairedPrompt));
    for (const pattern of missingTerms) {
      errors.push(`missing_required_prompt_term:${pattern}`);
    }

    return {
      passed: errors.length === 0,
      errors,
      repairedPrompt,
      spec
    };
  }

  private static validateSpec(spec: ViralProtocolSpec): string[] {
    const errors: string[] = [];
    if (spec.hookWindowSeconds > 1.0) errors.push('hookWindowSeconds_must_be_lte_1_0');
    if (spec.patternInterruptSecond < 1.0 || spec.patternInterruptSecond > 1.5) errors.push('patternInterruptSecond_must_be_1_0_to_1_5');
    if (spec.maxShotDurationSeconds > 2.5) errors.push('maxShotDurationSeconds_must_be_lte_2_5');
    if (spec.payoffStartSecond < 4.5 || spec.payoffStartSecond > 7.5) errors.push('payoffStartSecond_must_be_4_5_to_7_5');
    if (spec.payoffEndSecond < 4.5 || spec.payoffEndSecond > 7.5) errors.push('payoffEndSecond_must_be_4_5_to_7_5');
    if (spec.payoffEndSecond < spec.payoffStartSecond) errors.push('payoffEndSecond_must_be_after_start');
    if (spec.totalDurationSeconds < 8.0 || spec.totalDurationSeconds > 9.0) errors.push('totalDurationSeconds_must_be_8_to_9');
    if (spec.loopClosure !== true) errors.push('loopClosure_must_be_true');
    if (!ALLOWED_AESTHETICS.includes(spec.requiredAesthetic)) errors.push('requiredAesthetic_not_allowed');
    if (!ALLOWED_CONFLICTS.includes(spec.conflictType)) errors.push('conflictType_not_allowed');
    return errors;
  }

  private static repairPrompt(prompt: string, spec: ViralProtocolSpec): string {
    return [
      `${spec.requiredAesthetic}, photorealistic grainy low-fi vertical recording.`,
      `A generic adult shopper rudely hits an unbranded self-checkout machine at 0.0s.`,
      `At ${spec.patternInterruptSecond.toFixed(1)}s the device screen flashes red with a harmless warning beep.`,
      `Use fast cuts and zoom resets; no shot lasts over ${spec.maxShotDurationSeconds.toFixed(1)}s.`,
      `Between ${spec.payoffStartSecond.toFixed(1)}s and ${spec.payoffEndSecond.toFixed(1)}s, the machine sprays harmless foam onto the shopper's jacket as slapstick instant karma.`,
      `Total duration ${spec.totalDurationSeconds.toFixed(1)}s.`,
      `The final frame matches the opening frame for a seamless loop.`,
      prompt
    ].join(' ').replace(/\s+/g, ' ').trim();
  }

  private static asNumber(value: unknown, fallback: number): number {
    const numeric = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(numeric) ? numeric : fallback;
  }
}

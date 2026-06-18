export interface YppMetric {
  value: number;
  target: number;
  status: 'Good' | 'Warning' | 'Critical';
}

export interface YppAnalysisResult {
  overallScore: number;
  viralStatus: 'Seeding' | 'Rising' | 'Viral' | 'Dormant';
  metrics: {
    apv: YppMetric;
    ctr: YppMetric;
    engagement: YppMetric;
    shortsFeed: YppMetric;
  };
  insights: string[];
  actions: string[];
}

export interface YppAnalysisInput {
  apv?: number;
  ctr?: number;
  likes?: number;
  comments?: number;
  views?: number;
  shortsFeed?: number;
}

export class YPPAnalysisService {
  private static readonly TARGETS = {
    APV: 70,
    CTR: 5,
    ENGAGEMENT: 5,
    SHORTS_FEED: 90
  };

  public static analyze(input: YppAnalysisInput): YppAnalysisResult {
    const apv = input.apv ?? 0;
    const ctr = input.ctr ?? 0;
    const likes = input.likes ?? 0;
    const comments = input.comments ?? 0;
    const views = input.views ?? 0;
    const shortsFeed = input.shortsFeed ?? 0;

    const engagementRate = views > 0 ? ((likes + comments) / views) * 100 : 0;

    const getStatus = (val: number, target: number): 'Good' | 'Warning' | 'Critical' => {
      if (val >= target) return 'Good';
      if (val >= target * 0.7) return 'Warning';
      return 'Critical';
    };

    const metrics = {
      apv: { value: apv, target: this.TARGETS.APV, status: getStatus(apv, this.TARGETS.APV) },
      ctr: { value: ctr, target: this.TARGETS.CTR, status: getStatus(ctr, this.TARGETS.CTR) },
      engagement: { value: Number(engagementRate.toFixed(1)), target: this.TARGETS.ENGAGEMENT, status: getStatus(engagementRate, this.TARGETS.ENGAGEMENT) },
      shortsFeed: { value: shortsFeed, target: this.TARGETS.SHORTS_FEED, status: getStatus(shortsFeed, this.TARGETS.SHORTS_FEED) }
    };

    let score = 0;
    score += (Math.min(apv, 100) / this.TARGETS.APV) * 40;
    score += (Math.min(shortsFeed, 100) / this.TARGETS.SHORTS_FEED) * 30;
    score += (Math.min(engagementRate, 10) / this.TARGETS.ENGAGEMENT) * 20;
    score += (Math.min(ctr, 10) / this.TARGETS.CTR) * 10;
    const overallScore = Math.min(Math.round(score), 100);

    let viralStatus: YppAnalysisResult['viralStatus'] = 'Dormant';
    if (overallScore > 85 && views > 10000) viralStatus = 'Viral';
    else if (overallScore > 60) viralStatus = 'Rising';
    else if (overallScore > 30) viralStatus = 'Seeding';

    const insights: string[] = [];
    const actions: string[] = [];

    if (metrics.apv.status !== 'Good') {
      insights.push(`APV (${apv}%) is below target (${this.TARGETS.APV}%). Viewers drop off early.`);
      actions.push('Optimize hook in the first 3 seconds.');
      actions.push('Remove dead air in the middle section.');
    }
    if (metrics.shortsFeed.status !== 'Good') {
      insights.push(`Shorts Feed traffic (${shortsFeed}%) is low. Algorithm not pushing content.`);
      actions.push('Check first-hour velocity; upload at golden hours.');
    }
    if (metrics.engagement.status !== 'Good') {
      insights.push(`Engagement (${engagementRate.toFixed(1)}%) is low.`);
      actions.push('Add CTA overlays and pinned comment hooks.');
      actions.push('Reply to comments immediately to boost signals.');
    }

    return { overallScore, viralStatus, metrics, insights, actions };
  }

  public static generateMarkdown(result: YppAnalysisResult): string {
    const statusIcon = (s: string) => s === 'Good' ? '[OK]' : s === 'Warning' ? '[!]' : '[X]';
    const lines = [
      '# YPP Algorithm Analysis Report',
      `**Generated**: ${new Date().toISOString()}`,
      '',
      '## Core Status',
      `- **Overall Score**: ${result.overallScore}/100`,
      `- **Viral Status**: **${result.viralStatus.toUpperCase()}**`,
      '',
      '## Key Metrics',
      '',
      '| Metric | Value | Target | Status |',
      '|--------|-------|--------|--------|',
      `| APV (Retention) | ${result.metrics.apv.value}% | ${result.metrics.apv.target}% | ${statusIcon(result.metrics.apv.status)} |`,
      `| Shorts Feed | ${result.metrics.shortsFeed.value}% | ${result.metrics.shortsFeed.target}% | ${statusIcon(result.metrics.shortsFeed.status)} |`,
      `| Engagement Rate | ${result.metrics.engagement.value}% | ${result.metrics.engagement.target}% | ${statusIcon(result.metrics.engagement.status)} |`,
      `| CTR | ${result.metrics.ctr.value}% | ${result.metrics.ctr.target}% | ${statusIcon(result.metrics.ctr.status)} |`,
      '',
      '## Insights & Actions',
      ...result.insights.map(i => `- ${i}`),
      '',
      '### Recommended Actions',
      ...result.actions.map(a => `- [ ] ${a}`)
    ];
    return lines.join('\n');
  }
}

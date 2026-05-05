// server/services/trend-aggregator/types.ts

export interface TrendSource {
  platform: 'google-trends' | 'youtube' | 'douyin' | 'tiktok';
  title: string;
  category: string;
  heatIndex: number; // 0-100 normalized
  timestamp: Date;
  url: string;
  metadata: Record<string, unknown>;
}

export interface NormalizedTrend {
  id: string;
  keywords: string[];
  category: string;
  score: number; // 0-100
  velocity: 'rising' | 'stable' | 'falling';
  platforms: TrendSource[]; // Cross-platform validation
  contentSuggestions: ContentSuggestion[];
  createdAt: Date;
}

export interface ContentSuggestion {
  id: string;
  title: string;
  angle: string; // Content angle
  estimatedReach: number;
  confidence: number; // 0-1
  rationale: string;
}

export interface TrendQuery {
  platforms: TrendSource['platform'][];
  timeWindow: '1h' | '6h' | '24h' | '7d';
  categories?: string[];
  minScore?: number;
}

export interface TrendFeedback {
  trendId: string;
  adopted: boolean;
  actualViews?: number;
  predictedViews: number;
  publishedAt?: Date;
  notes?: string;
}

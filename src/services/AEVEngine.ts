export interface AEVMetrics {
    views: number;
    viewsTrend: number; // Percentage change
    watchTime: number;
    watchTimeTrend: number;
    subscribers: number;
    subscribersTrend: number;
    retentionRate: number; // VVS
    avdPercent: number; // Average View Duration %
    interactionRate: number; // Engagement (likes, comments, etc.)
    initialEngagement: boolean; // fdecay
    sessionDepth: number; // hsession
    fanActivation: number; // ganomaly
    trendAlignment: number; // trend (0.0 - 1.0)
}

export interface AEVResult {
    totalScore: number;
    bottlenecks: string[];
    recommendations: string[];
}

export class AEVEngine {
    /**
     * AEVtotal = (VVS · AVD) · Σ[Σ(We · fdecay · ganomaly · hsession)]
     */
    static calculate(metrics: AEVMetrics): AEVResult {
        // Base Leverage: VVS * AVD
        const baseLeverage = metrics.retentionRate * (metrics.avdPercent / 100);
        
        // Multipliers (normalized for scoring balance)
        const interactionWeight = metrics.interactionRate > 0.05 ? 1.2 : 0.8; // We
        const decayFactor = metrics.initialEngagement ? 1.5 : 0.5; // fdecay
        const growthAnomaly = metrics.fanActivation > 0.1 ? 1.3 : 1.0; // ganomaly
        const sessionMultiplier = metrics.sessionDepth > 1.2 ? 1.4 : 0.9; // hsession
        const trendMultiplier = 1.0 + (metrics.trendAlignment * 0.5); // trend contribution (up to +50%)
        
        const combinedMultipliers = interactionWeight * decayFactor * growthAnomaly * sessionMultiplier * trendMultiplier;
        
        const totalScore = baseLeverage * combinedMultipliers * 1000; // Scaling for readability

        const bottlenecks: string[] = [];
        const recommendations: string[] = [];

        // Diagnostic Logic
        if (metrics.retentionRate < 0.6) {
            bottlenecks.push('Retention Rate (VVS) below 60%');
            recommendations.push('Improve opening hook (first 30s) to increase retention.');
        }
        
        if (metrics.avdPercent < 40) {
            bottlenecks.push('Average View Duration (AVD) below 40%');
            recommendations.push('Tighten video editing and remove fluff to keep viewers watching longer.');
        }

        if (!metrics.initialEngagement) {
            bottlenecks.push('Weak initial engagement (fdecay)');
            recommendations.push('Promote video immediately after publishing to internal groups or community tab.');
        }

        if (metrics.sessionDepth < 1.1) {
            bottlenecks.push('Low Session Depth (hsession)');
            recommendations.push('Use end screens and cards to guide viewers to more content.');
        }

        if (metrics.trendAlignment < 0.5) {
            bottlenecks.push('Weak Trend Alignment');
            recommendations.push('Incorporate more trending keywords and topics to improve search visibility.');
        }

        return {
            totalScore: Math.round(totalScore),
            bottlenecks,
            recommendations
        };
    }
}

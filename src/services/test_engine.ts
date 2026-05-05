import { AEVEngine, AEVMetrics } from './AEVEngine.js';

function testEngine() {
    const baseMetrics: AEVMetrics = {
        views: 1000,
        viewsTrend: 0.1,
        watchTime: 50,
        watchTimeTrend: 0.05,
        subscribers: 10,
        subscribersTrend: 0.02,
        retentionRate: 0.7,
        avdPercent: 50,
        interactionRate: 0.06,
        initialEngagement: true,
        sessionDepth: 1.3,
        fanActivation: 0.15,
        trendAlignment: 0.0 // No trend alignment initially
    };

    const resultNoTrend = AEVEngine.calculate(baseMetrics);
    console.log('Score (No Trend):', resultNoTrend.totalScore);

    const metricsWithTrend = { ...baseMetrics, trendAlignment: 1.0 };
    const resultWithTrend = AEVEngine.calculate(metricsWithTrend);
    console.log('Score (Max Trend):', resultWithTrend.totalScore);

    if (resultWithTrend.totalScore > resultNoTrend.totalScore) {
        console.log('SUCCESS: Trend alignment correctly increases the score.');
    } else {
        console.error('FAILURE: Trend alignment did not increase the score.');
    }
}

testEngine();

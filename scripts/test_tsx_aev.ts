console.log('TSX test start');
import { AEVEngine } from '../src/services/AEVEngine';
console.log('Import successful');
const res = AEVEngine.calculate({
    views: 1000, viewsTrend: 0, watchTime: 10, watchTimeTrend: 0, subscribers: 10, subscribersTrend: 0,
    retentionRate: 0.5, avdPercent: 50, interactionRate: 0.05, initialEngagement: true, sessionDepth: 1.1, fanActivation: 0.05, trendAlignment: 0.5
});
console.log('Result:', res.totalScore);

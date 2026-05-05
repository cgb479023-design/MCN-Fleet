import { TrendSensor } from './TrendSensor.js';

async function test() {
    try {
        const trends = await TrendSensor.getTrendingKeywords('AI');
        console.log('SUCCESS: Trends found:', JSON.stringify(trends, null, 2));
    } catch (e) {
        console.error('FAILURE:', e);
    }
}

test();

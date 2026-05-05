import { ViralEvolutionService } from './viralEvolutionService';

async function testPatch() {
    console.log('🧪 Starting Metabolic Patch Verification...');
    const service = new ViralEvolutionService();

    // 1. Test Prediction (JSON parsing check)
    console.log('--- Testing Multi-Dim Prediction ---');
    const title = "How AI Agents are Evolving";
    const hook = "Stop using basic ChatGPT, the world just changed...";
    
    try {
        const scores = await service.predictViralPotential(title, hook);
        console.log('Prediction Output:', JSON.stringify(scores, null, 2));
    } catch (e) {
        console.error('Prediction Failed:', e);
    }

    // 2. Test Strategy Crossover (Diversity selection check)
    console.log('--- Testing Diversity Strategy Crossover ---');
    try {
        const strategy = await service.proposeEvolvedStrategy('chan_123', 'AI Tech');
        console.log('Evolved Strategy (First 100 chars):', strategy.substring(0, 100) + '...');
    } catch (e) {
        console.error('Strategy Propose Failed:', e);
    }
}

testPatch();

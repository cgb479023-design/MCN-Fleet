import { DopamineService } from '../server/services/dopamineService';
import { DCCPCompiler } from '../server/services/DCCPCompiler';

const dopamineService = new (DopamineService as any)();
const audit = dopamineService.auditQualityGate.bind(dopamineService);

const testPrompt = "Test Niche";
const compiledPrompt = DCCPCompiler.compile(testPrompt);

console.log("--- Compiled Prompt ---");
console.log(compiledPrompt);

// Mocking some AI responses
const validResponse = {
    type: 'text',
    content: { title: "正在捕获物理视界脉冲... 揭秘赛博朋克的真相" }
};

const invalidResponse = {
    type: 'text',
    content: { title: "Hello world this is a test" }
};

const legacyValidResponse = {
    type: 'text',
    content: { title: "WARNING! The secret revealed." }
};

console.log("\n--- Audit Results ---");
console.log(`Valid IPE Signal: ${audit(validResponse)} (Expected: true)`);
console.log(`Legacy Valid Signal: ${audit(legacyValidResponse)} (Expected: true)`);
console.log(`Invalid Signal: ${audit(invalidResponse)} (Expected: false)`);

if (audit(validResponse) && !audit(invalidResponse) && audit(legacyValidResponse)) {
    console.log("\n✅ DNA Audit Hardening Verified.");
} else {
    console.log("\n❌ Audit Failure detected.");
    process.exit(1);
}

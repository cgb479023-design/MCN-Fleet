import { AutonomousOrchestrator } from '../server/services/autonomousOrchestrator';
import { DCCPCompiler } from '../server/services/DCCPCompiler';
import fs from 'fs';
import path from 'path';

const orchestrator = new (AutonomousOrchestrator as any)();
const genePath = path.join(process.cwd(), '.claude', 'skills', 'IPE_GENE.md');

console.log("--- Initial Gene ---");
console.log(fs.readFileSync(genePath, 'utf-8'));

console.log("\n--- Triggering Meta-Agent Mutation ---");
orchestrator.triggerMetaAgentMutation();

console.log("\n--- Mutated Gene ---");
const mutatedGene = fs.readFileSync(genePath, 'utf-8');
console.log(mutatedGene);

console.log("\n--- Verifying DCCPCompiler Integration ---");
const compiled = DCCPCompiler.compile("Verification Niche");
if (compiled.includes("WARNING! 不可忽视的真相！")) {
    console.log("✅ Meta-Agent Mutation Verified. DNA evolved.");
} else {
    console.log("❌ Compilation Failure. DNA corruption detected.");
    process.exit(1);
}

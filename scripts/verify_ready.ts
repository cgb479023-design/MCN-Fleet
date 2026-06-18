import { computeReadiness } from '../server/services/readinessService';

function main() {
  const report = computeReadiness();
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 2;
}

main();


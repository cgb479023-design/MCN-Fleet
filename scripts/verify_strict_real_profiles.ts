import { runAuthorizationCheck } from './verify_strict_real_auth.ts';

runAuthorizationCheck().catch((error) => {
  console.error(`[STRICT-PREFLIGHT] failed: ${error.message}`);
  process.exit(2);
});

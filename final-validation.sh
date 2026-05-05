#!/bin/bash

# Final Validation Test Script
# Verifies all new files exist, compiles TypeScript, runs hardening validation, reports completeness

echo "=== Final Validation Test ==="

# 1. Verify all new files exist
echo -e "\n[1/4] Verifying new files exist..."
NEW_FILES=(
    "scripts/validate-hardening.ts"
    "scripts/validate-hardening-packages.ts"
    "scripts/verify_strict_real_auth.ts"
    "scripts/verify_strict_real_profiles.ts"
    "scripts/verify_growth_compliance.ts"
    "scripts/verify_upload_runtime_preflight.ts"
    "scripts/verify_all_auth.ts"
    "scripts/verify_askstudio_auth.ts"
    "scripts/verify_meta_agent.ts"
    "scripts/verify_video_platform_readiness.ts"
    "scripts/verify_ignition.ts"
    "scripts/final_manifest.ts"
    "scripts/ignite_and_observe.ts"
    "scripts/fix_and_ignite.ts"
    "scripts/auto_login.ts"
    "scripts/login_ghost_profiles.ts"
    "scripts/batch_login.ts"
    "scripts/ghostfleet_attack.ts"
    "scripts/e2e_asset_publish_feedback.ts"
    "scripts/e2e_video_live_generation.ts"
    "scripts/e2e_evolution_feedback_live.ts"
    "scripts/e2e_full_pipeline.ts"
    "scripts/e2e_web_workflows.ts"
    "scripts/clear_e2e_active_queue.ts"
    "scripts/test_resilience.ts"
    "scripts/test_gene_lifecycle.ts"
    "scripts/test_survival_tier.ts"
    "scripts/test_db.ts"
    "scripts/test_tsx_aev.ts"
    "scripts/aev_diagnosis.ts"
    "scripts/e2e_local_smoke.ts"
    "scripts/diagnose_v7.ts"
    "scripts/diagnose_v8.ts"
    "scripts/stress_test_v8.ts"
    "scripts/protocol_audit.ts"
    "scripts/evolve_server.ts"
    "scripts/force_activate.ts"
    "scripts/check_states.ts"
    "scripts/ignite_war_room.ts"
    "scripts/test_ipe_signal.ts"
    "scripts/migrate.ts"
    "scripts/debug_install.ts"
    "scripts/install_playwright.ts"
    "scripts/check_env.ts"
    "scripts/test_ghost_failover.ts"
    "scripts/upload_short.ts"
    "scripts/fleet_commander.ts"
    "scripts/verify_db.ts"
    "scripts/verify_matrix_env.ts"
    "scripts/verify_browser_launch.ts"
    "scripts/simple_browser_test.ts"
    "scripts/interactive_dom_explorer.ts"
    "scripts/diag_askstudio_surface.ts"
    "scripts/diag_askstudio_isolated.ts"
    "scripts/login_karen.ts"
    "scripts/login_askstudio.ts"
    "scripts/verify_upload_flow.ts"
    "scripts/verify_upload_flow_v2.ts"
    "scripts/verify_upload_flow_v3.ts"
    "scripts/verify_upload_flow_v4.ts"
    "scripts/verify_upload_flow_v5.ts"
    "scripts/verify_upload_flow_v6.ts"
    "scripts/verify_upload_flow_v7.ts"
    "scripts/verify_upload_flow_v8.ts"
    "scripts/verify_upload_flow_v9.ts"
    "scripts/verify_upload_flow_v10.ts"
    "scripts/verify_upload_flow_v11.ts"
    "scripts/verify_upload_flow_v12.ts"
    "scripts/verify_upload_flow_v13.ts"
    "scripts/platform_login.ts"
    "scripts/googleOAuthRoutes.ts"
    "server/config.ts"
    "server/index.ts"
    "server/routes/evolutionWorkflowRoutes.ts"
    "server/routes/fleetRoutes.ts"
    "server/routes/googleOAuthRoutes.ts"
    "server/routes/extensionVideoRelayRoutes.ts"
    "server/repositories/channel.repository.ts"
    "server/repositories/interfaces.ts"
    "server/matrix/MatrixUploader.ts"
    "server/matrix/StealthProfile.ts"
    "server/matrix/AutoRepair.ts"
    "server/matrix/ProxyPool.ts"
    "server/matrix/SemanticDomIntrospector.ts"
    "server/matrix/generators/BaseVideoGenerator.ts"
    "server/matrix/generators/GoogleFlowAdapter.ts"
    "server/matrix/generators/GoogleVidsAdapter.ts"
    "server/matrix/generators/GeminiGenAdapter.ts"
    "server/matrix/generators/VeoApiDirectAdapter.ts"
    "server/matrix/generators/XiaoYunQueAdapter.ts"
    "prisma.config.ts"
    "playwright.config.ts"
    "vitest.config.ts"
    "tsconfig.json"
)

ALL_EXIST=true
for file in "${NEW_FILES[@]}"; do
    if [[ ! -f "$file" ]]; then
        echo "❌ MISSING: $file"
        ALL_EXIST=false
    fi
done

if $ALL_EXIST; then
    echo "✅ All $${#NEW_FILES[@]} new files exist"
else
    echo "❌ Some new files are missing"
fi

# 2. Compile TypeScript files to check for syntax errors
echo -e "\n[2/4] Compiling TypeScript for syntax errors..."
if npx tsc --noEmit 2>&1 | grep -q "error"; then
    echo "❌ TypeScript compilation failed - see errors above"
    TSC_ERROR=true
else
    echo "✅ TypeScript compilation successful (no syntax errors)"
    TSC_ERROR=false
fi

# 3. Run the hardening validation
echo -e "\n[3/4] Running hardening validation..."
if npx ts-node scripts/validate-hardening.ts 2>&1; then
    echo "✅ Hardening validation passed"
    HARDENING_PASS=true
else
    echo "❌ Hardening validation failed"
    HARDENING_PASS=false
fi

# 4. Report on implementation completeness
echo -e "\n[4/4] Implementation Completeness Report"
echo "----------------------------------------"
if $ALL_EXIST && ! $TSC_ERROR && $HARDENING_PASS; then
    echo "🎉 IMPLEMENTATION COMPLETE: All validations passed"
    exit 0
else
    echo "⚠️  IMPLEMENTATION INCOMPLETE: See failures above"
    exit 1
fi
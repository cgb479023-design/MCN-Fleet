# Graph Report - G:\MCN Fleet  (2026-04-24)

## Corpus Check
- Large corpus: 583 files · ~1,049,332 words. Semantic extraction will be expensive (many Claude tokens). Consider running on a subfolder, or use --no-semantic to run AST-only.

## Summary
- 745 nodes · 1159 edges · 114 communities detected
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
- Token cost: 0 input · 0 output

## God Nodes (most connected - your core abstractions)
1. `XiaoYunQueAdapter` - 24 edges
2. `main()` - 17 edges
3. `SeeDanceService` - 17 edges
4. `AutonomousOrchestrator` - 16 edges
5. `GeminigenVeoService` - 15 edges
6. `ResponseParser` - 15 edges
7. `ProxyPool` - 13 edges
8. `AskStudioAgent` - 13 edges
9. `GoogleFlowService` - 13 edges
10. `FleetManager` - 11 edges

## Surprising Connections (you probably didn't know these)
- None detected - all connections are within the same source files.

## Communities

### Community 0 - "Community 0"
Cohesion: 0.03
Nodes (20): AutoRepair, DCCPCompiler, GeminiGenAdapter, main(), postCommentWithProfile(), GoogleFlowAdapter, GoogleVidsAdapter, startServer() (+12 more)

### Community 1 - "Community 1"
Cohesion: 0.16
Nodes (24): clearActiveManifestQueue(), compactState(), ensureDir(), generatePlan(), getPlanMap(), hasForbiddenMarker(), hasGeneFitness(), hasRetentionSnapshot() (+16 more)

### Community 2 - "Community 2"
Cohesion: 0.1
Nodes (3): GoogleTrendsAdapter, TrendAggregator, YouTubeAdapter

### Community 3 - "Community 3"
Cohesion: 0.21
Nodes (1): XiaoYunQueAdapter

### Community 4 - "Community 4"
Cohesion: 0.11
Nodes (1): ApiService

### Community 5 - "Community 5"
Cohesion: 0.14
Nodes (4): DatabaseService, RetentionTelemetryService, TrendSensor, YouTubeSyncWorker

### Community 6 - "Community 6"
Cohesion: 0.28
Nodes (1): SeeDanceService

### Community 7 - "Community 7"
Cohesion: 0.26
Nodes (1): AutonomousOrchestrator

### Community 8 - "Community 8"
Cohesion: 0.31
Nodes (14): captureApi(), dumpDiagnostics(), ensureDir(), ensureIgniteReady(), main(), parseResponseBody(), semanticClick(), stamp() (+6 more)

### Community 9 - "Community 9"
Cohesion: 0.26
Nodes (1): GeminigenVeoService

### Community 10 - "Community 10"
Cohesion: 0.28
Nodes (1): ResponseParser

### Community 11 - "Community 11"
Cohesion: 0.27
Nodes (11): addSortIndicators(), enableUI(), getNthColumn(), getTable(), getTableBody(), getTableHeader(), loadColumns(), loadData() (+3 more)

### Community 12 - "Community 12"
Cohesion: 0.21
Nodes (1): ProxyPool

### Community 13 - "Community 13"
Cohesion: 0.31
Nodes (1): AskStudioAgent

### Community 14 - "Community 14"
Cohesion: 0.29
Nodes (1): GoogleFlowService

### Community 15 - "Community 15"
Cohesion: 0.41
Nodes (11): Get-DescendantPids(), Get-ListeningPids(), Get-ServerPid(), Is-Healthy(), Is-PortListening(), Is-ProcessAlive(), Resolve-DevCommand(), Resolve-ServerPid() (+3 more)

### Community 16 - "Community 16"
Cohesion: 0.21
Nodes (4): getBestFallbackVideoAsset(), looksLikeMp4(), GoogleVidsService, VeoApiDirectAdapter

### Community 17 - "Community 17"
Cohesion: 0.35
Nodes (8): a(), B(), D(), g(), i(), k(), Q(), y()

### Community 18 - "Community 18"
Cohesion: 0.2
Nodes (4): generateFinalReport(), runDiagnosis(), AEVEngine, AEVScraper

### Community 19 - "Community 19"
Cohesion: 0.25
Nodes (1): FleetManager

### Community 20 - "Community 20"
Cohesion: 0.44
Nodes (1): GeminiGhostService

### Community 21 - "Community 21"
Cohesion: 0.4
Nodes (1): SysLogService

### Community 22 - "Community 22"
Cohesion: 0.22
Nodes (1): ChannelRepository

### Community 23 - "Community 23"
Cohesion: 0.53
Nodes (1): AutoCommentService

### Community 24 - "Community 24"
Cohesion: 0.33
Nodes (1): RetentionGenomeService

### Community 25 - "Community 25"
Cohesion: 0.32
Nodes (1): MatrixUploader

### Community 26 - "Community 26"
Cohesion: 0.5
Nodes (7): dumpDiagnostics(), ensureDir(), gotoWithFallback(), isKeepOpenEnabled(), launchBrowser(), run(), semanticClickGenerate()

### Community 27 - "Community 27"
Cohesion: 0.46
Nodes (7): calculateCoolDown(), getSoul(), getTrendingTopics(), isAlive(), neuralLoop(), sleep(), updateMemory()

### Community 28 - "Community 28"
Cohesion: 0.43
Nodes (1): SemanticDomIntrospector

### Community 29 - "Community 29"
Cohesion: 0.52
Nodes (6): captureConsoleErrors(), runTests(), sleep(), verifyFleetDashboard(), verifyIgnitePanel(), verifyPublishPlan()

### Community 30 - "Community 30"
Cohesion: 0.48
Nodes (1): SovereignWalletService

### Community 31 - "Community 31"
Cohesion: 0.43
Nodes (1): ViralEvolutionService

### Community 32 - "Community 32"
Cohesion: 0.53
Nodes (1): RalphLoopOrchestrator

### Community 33 - "Community 33"
Cohesion: 0.6
Nodes (5): base32Decode(), generateTOTP(), hmacSha1(), loginAccount(), main()

### Community 34 - "Community 34"
Cohesion: 0.67
Nodes (5): main(), observeMetrics(), pinFirstComment(), postComment(), smartClick()

### Community 35 - "Community 35"
Cohesion: 0.6
Nodes (5): ensureDir(), isUnauthorizedUrl(), main(), stamp(), verifyProfile()

### Community 36 - "Community 36"
Cohesion: 0.47
Nodes (1): DopamineService

### Community 37 - "Community 37"
Cohesion: 0.47
Nodes (1): GenomeFitnessService

### Community 38 - "Community 38"
Cohesion: 0.4
Nodes (1): GenomeSelectorService

### Community 39 - "Community 39"
Cohesion: 0.47
Nodes (1): GhostCommenter

### Community 40 - "Community 40"
Cohesion: 0.6
Nodes (1): TrendContextService

### Community 41 - "Community 41"
Cohesion: 0.7
Nodes (4): goToNext(), goToPrevious(), makeCurrent(), toggleClass()

### Community 42 - "Community 42"
Cohesion: 0.8
Nodes (4): ensureDir(), main(), stamp(), verifyProfile()

### Community 43 - "Community 43"
Cohesion: 0.6
Nodes (1): ArenaGhostService

### Community 44 - "Community 44"
Cohesion: 0.6
Nodes (1): AssetIntelligence

### Community 45 - "Community 45"
Cohesion: 0.6
Nodes (1): CircuitBreaker

### Community 46 - "Community 46"
Cohesion: 0.5
Nodes (1): ViralGeneticService

### Community 47 - "Community 47"
Cohesion: 1.0
Nodes (3): ensureDir(), main(), snapshot()

### Community 48 - "Community 48"
Cohesion: 0.83
Nodes (3): log(), main(), screenshot()

### Community 49 - "Community 49"
Cohesion: 0.67
Nodes (1): AIProviderFactory

### Community 50 - "Community 50"
Cohesion: 0.67
Nodes (1): GeminigenService

### Community 51 - "Community 51"
Cohesion: 0.67
Nodes (1): VeoService

### Community 52 - "Community 52"
Cohesion: 1.0
Nodes (2): main(), openPlatform()

### Community 53 - "Community 53"
Cohesion: 1.0
Nodes (2): check(), runAudit()

### Community 54 - "Community 54"
Cohesion: 1.0
Nodes (2): assert(), run()

### Community 55 - "Community 55"
Cohesion: 1.0
Nodes (2): assert(), run()

### Community 56 - "Community 56"
Cohesion: 1.0
Nodes (2): assert(), run()

### Community 57 - "Community 57"
Cohesion: 1.0
Nodes (2): main(), waitForUploadComplete()

### Community 58 - "Community 58"
Cohesion: 0.67
Nodes (0): 

### Community 59 - "Community 59"
Cohesion: 1.0
Nodes (2): log(), run()

### Community 60 - "Community 60"
Cohesion: 1.0
Nodes (0): 

### Community 61 - "Community 61"
Cohesion: 1.0
Nodes (0): 

### Community 62 - "Community 62"
Cohesion: 1.0
Nodes (0): 

### Community 63 - "Community 63"
Cohesion: 1.0
Nodes (0): 

### Community 64 - "Community 64"
Cohesion: 1.0
Nodes (0): 

### Community 65 - "Community 65"
Cohesion: 1.0
Nodes (0): 

### Community 66 - "Community 66"
Cohesion: 1.0
Nodes (0): 

### Community 67 - "Community 67"
Cohesion: 1.0
Nodes (0): 

### Community 68 - "Community 68"
Cohesion: 1.0
Nodes (0): 

### Community 69 - "Community 69"
Cohesion: 1.0
Nodes (0): 

### Community 70 - "Community 70"
Cohesion: 1.0
Nodes (0): 

### Community 71 - "Community 71"
Cohesion: 1.0
Nodes (0): 

### Community 72 - "Community 72"
Cohesion: 1.0
Nodes (0): 

### Community 73 - "Community 73"
Cohesion: 1.0
Nodes (0): 

### Community 74 - "Community 74"
Cohesion: 1.0
Nodes (0): 

### Community 75 - "Community 75"
Cohesion: 1.0
Nodes (0): 

### Community 76 - "Community 76"
Cohesion: 1.0
Nodes (0): 

### Community 77 - "Community 77"
Cohesion: 1.0
Nodes (0): 

### Community 78 - "Community 78"
Cohesion: 1.0
Nodes (0): 

### Community 79 - "Community 79"
Cohesion: 1.0
Nodes (0): 

### Community 80 - "Community 80"
Cohesion: 1.0
Nodes (0): 

### Community 81 - "Community 81"
Cohesion: 1.0
Nodes (0): 

### Community 82 - "Community 82"
Cohesion: 1.0
Nodes (0): 

### Community 83 - "Community 83"
Cohesion: 1.0
Nodes (0): 

### Community 84 - "Community 84"
Cohesion: 1.0
Nodes (0): 

### Community 85 - "Community 85"
Cohesion: 1.0
Nodes (0): 

### Community 86 - "Community 86"
Cohesion: 1.0
Nodes (0): 

### Community 87 - "Community 87"
Cohesion: 1.0
Nodes (0): 

### Community 88 - "Community 88"
Cohesion: 1.0
Nodes (0): 

### Community 89 - "Community 89"
Cohesion: 1.0
Nodes (0): 

### Community 90 - "Community 90"
Cohesion: 1.0
Nodes (0): 

### Community 91 - "Community 91"
Cohesion: 1.0
Nodes (0): 

### Community 92 - "Community 92"
Cohesion: 1.0
Nodes (0): 

### Community 93 - "Community 93"
Cohesion: 1.0
Nodes (0): 

### Community 94 - "Community 94"
Cohesion: 1.0
Nodes (0): 

### Community 95 - "Community 95"
Cohesion: 1.0
Nodes (0): 

### Community 96 - "Community 96"
Cohesion: 1.0
Nodes (0): 

### Community 97 - "Community 97"
Cohesion: 1.0
Nodes (0): 

### Community 98 - "Community 98"
Cohesion: 1.0
Nodes (0): 

### Community 99 - "Community 99"
Cohesion: 1.0
Nodes (0): 

### Community 100 - "Community 100"
Cohesion: 1.0
Nodes (0): 

### Community 101 - "Community 101"
Cohesion: 1.0
Nodes (0): 

### Community 102 - "Community 102"
Cohesion: 1.0
Nodes (0): 

### Community 103 - "Community 103"
Cohesion: 1.0
Nodes (0): 

### Community 104 - "Community 104"
Cohesion: 1.0
Nodes (0): 

### Community 105 - "Community 105"
Cohesion: 1.0
Nodes (0): 

### Community 106 - "Community 106"
Cohesion: 1.0
Nodes (0): 

### Community 107 - "Community 107"
Cohesion: 1.0
Nodes (0): 

### Community 108 - "Community 108"
Cohesion: 1.0
Nodes (0): 

### Community 109 - "Community 109"
Cohesion: 1.0
Nodes (0): 

### Community 110 - "Community 110"
Cohesion: 1.0
Nodes (0): 

### Community 111 - "Community 111"
Cohesion: 1.0
Nodes (0): 

### Community 112 - "Community 112"
Cohesion: 1.0
Nodes (0): 

### Community 113 - "Community 113"
Cohesion: 1.0
Nodes (0): 

## Knowledge Gaps
- **Thin community `Community 60`** (2 nodes): `vite.config.ts`, `manualChunks()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 61`** (2 nodes): `diagnose_v8.ts`, `run()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 62`** (2 nodes): `diag_askstudio_isolated.ts`, `main()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 63`** (2 nodes): `e2e-full.ps1`, `Invoke-Step()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 64`** (2 nodes): `e2e-smoke.ps1`, `Invoke-Step()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 65`** (2 nodes): `evolve_server.ts`, `startAndVerify()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 66`** (2 nodes): `fix_and_ignite.ts`, `main()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 67`** (2 nodes): `interactive_dom_explorer.ts`, `interactiveDomExplorer()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 68`** (2 nodes): `login_askstudio.ts`, `main()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 69`** (2 nodes): `login_karen.ts`, `loginKaren()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 70`** (2 nodes): `simple_browser_test.ts`, `test()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 71`** (2 nodes): `verify_askstudio_auth.ts`, `main()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 72`** (2 nodes): `verify_auth.ts`, `verifyAuth()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 73`** (2 nodes): `verify_browser_launch.ts`, `verifyBrowserLaunch()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 74`** (2 nodes): `verify_ignition.ts`, `verifyIgnitionUI()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 75`** (2 nodes): `verify_matrix_env.ts`, `check()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 76`** (2 nodes): `verify_upload_flow.ts`, `verifyUploadFlow()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 77`** (2 nodes): `verify_upload_flow_v10.ts`, `verify()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 78`** (2 nodes): `verify_upload_flow_v11.ts`, `verify()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 79`** (2 nodes): `verify_upload_flow_v12.ts`, `verify()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 80`** (2 nodes): `verify_upload_flow_v13.ts`, `verify()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 81`** (2 nodes): `verify_upload_flow_v2.ts`, `verifyUploadFlow()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 82`** (2 nodes): `verify_upload_flow_v3.ts`, `verifyUploadFlow()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 83`** (2 nodes): `verify_upload_flow_v4.ts`, `verifyUploadFlow()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 84`** (2 nodes): `verify_upload_flow_v5.ts`, `verifyUploadFlow()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 85`** (2 nodes): `verify_upload_flow_v6.ts`, `quickVerify()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 86`** (2 nodes): `verify_upload_flow_v7.ts`, `verify()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 87`** (2 nodes): `verify_upload_flow_v8.ts`, `verify()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 88`** (2 nodes): `verify_upload_flow_v9.ts`, `verify()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 89`** (2 nodes): `App.tsx`, `App()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 90`** (2 nodes): `test_engine.ts`, `testEngine()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 91`** (2 nodes): `test_trend.ts`, `test()`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 92`** (1 nodes): `check_results.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 93`** (1 nodes): `generate-dna-capsule.ps1`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 94`** (1 nodes): `playwright.config.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 95`** (1 nodes): `run_graphify.py`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 96`** (1 nodes): `synapse-verify.ps1`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 97`** (1 nodes): `test_generate.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 98`** (1 nodes): `test_tsx.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 99`** (1 nodes): `check_env.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 100`** (1 nodes): `check_states.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 101`** (1 nodes): `debug_install.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 102`** (1 nodes): `diagnose_v7.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 103`** (1 nodes): `fleet_commander.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 104`** (1 nodes): `force_activate.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 105`** (1 nodes): `health-check.ps1`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 106`** (1 nodes): `ignite_war_room.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 107`** (1 nodes): `install_playwright.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 108`** (1 nodes): `test_db.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 109`** (1 nodes): `main.tsx`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 110`** (1 nodes): `vite-env.d.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 111`** (1 nodes): `frontend.spec.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 112`** (1 nodes): `api.test.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.
- **Thin community `Community 113`** (1 nodes): `vph_radar_core.ts`
  Too small to be a meaningful cluster - may be noise or needs more connections extracted.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `XiaoYunQueAdapter` connect `Community 3` to `Community 0`?**
  _High betweenness centrality (0.037) - this node is a cross-community bridge._
- **Why does `SeeDanceService` connect `Community 6` to `Community 0`?**
  _High betweenness centrality (0.026) - this node is a cross-community bridge._
- **Why does `AutonomousOrchestrator` connect `Community 7` to `Community 0`?**
  _High betweenness centrality (0.024) - this node is a cross-community bridge._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.03 - nodes in this community are weakly interconnected._
- **Should `Community 2` be split into smaller, more focused modules?**
  _Cohesion score 0.1 - nodes in this community are weakly interconnected._
- **Should `Community 4` be split into smaller, more focused modules?**
  _Cohesion score 0.11 - nodes in this community are weakly interconnected._
- **Should `Community 5` be split into smaller, more focused modules?**
  _Cohesion score 0.14 - nodes in this community are weakly interconnected._
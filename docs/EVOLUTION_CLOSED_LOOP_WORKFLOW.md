# Evolution Closed Loop Workflow

This document maps the requested `SENSE -> DECIDE -> ACT -> AMPLIFY` workflow onto the current MCN Fleet runtime.

## SENSE

`ClosedLoopEvolutionService` defines a seven-item sense queue:

1. `yppSprint`
2. `channelOverview`
3. `firstHourVelocity`
4. `audienceRetention`
5. `rewatchRatio`
6. `trafficSources`
7. `commentThemes`

The backend endpoint is:

```text
GET /api/evolution/sense-queue
```

For real collection, call:

```text
POST /api/evolution/closed-loop
```

with `collectSense` enabled. The service sends each high-priority prompt to `AskStudioAgent`, cleans Ask Studio UI noise, extracts numeric signals, and stores rows in `sense_snapshots`.

Strict-real collection rejects controlled Ask Studio fallback payloads before they enter `sense_snapshots`. A response containing fallback markers such as `Safe fallback plan generated` or `AskStudio fallback` fails the evolution run unless `ALLOW_AI_PROVIDER_FALLBACK_RESPONSE=true` is explicitly set for a degraded test.

## DECIDE

The decide layer aggregates normalized sense snapshots into:

- `apv`
- `firstHourVelocity`
- `vphBaselineRatio`
- `shortsFeedShare`
- `rewatchRatio`
- `viralPotential`
- `signalLevel`
- `burstMode`
- `recommendedCadenceMinutes`
- `burstUntil`
- `burstExitVphBaselineRatio`

`EXTREME` signals map to `burstMode = true` and `recommendedCadenceMinutes = 120`.
The current KAREN_AI threshold table is:

```json
{
  "apvExtreme": 0.7,
  "vphExtremeBaselineRatio": 2.0,
  "shortsFeedExtreme": 0.9,
  "rewatchExtreme": 1.0,
  "burstCadenceMinutes": 120,
  "burstDurationHours": 48,
  "burstExitVphBaselineRatio": 1.5
}
```

The AI plan prompt uses a 7-point protocol and a safety firewall:

- hook by 0.8 seconds and never later than 1.0 second
- pattern interrupt between 1.0 and 1.5 seconds, target 1.2 seconds
- maximum shot duration of 2.5 seconds
- payoff between 4.5 and 7.5 seconds
- strict seamless loop, final frame physically matching the opening frame
- one allowed lo-fi real-world aesthetic: `CCTV footage`, `Dashcam`, `Smartphone vertical recording`, `Security camera`, or `Digital Forensics`
- one allowed conflict type: `Human vs Smart Device`, `Human vs Infrastructure`, or `Human vs AI Robot`

The parser repairs common JSON issues, truncates titles below 80 characters, normalizes tags/playlists, and rewrites named copyrighted or public-figure references into generic archetypes.
Before a task is inserted, `ViralProtocolValidator` enforces the machine-readable protocol. Forbidden prompt content fails the run instead of being published: minors, public figures, protected-group references, politics, police/protests, severe crime, weapons, blood/gore, fatal harm, brands/IP, cinematic style, and studio lighting.

The validator also repairs missing positive constraints into the render prompt:

```text
generic adult subject
unbranded/generic device
photorealistic grainy low-fi vertical recording
harmless slapstick instant-karma payoff
final frame matches opening frame for seamless loop
```

AI provider output has the same anti-fallback gate. `AIProviderFactory` rejects controlled fallback JSON responses from Arena/Gemini/AskStudio unless `ALLOW_AI_PROVIDER_FALLBACK_RESPONSE=true`, so a successful DECIDE pass must come from a real provider response or an explicit test-supplied `rawPlan`.

## ACT I

The generated task is inserted into `manifests` as:

```text
status = PLANNED
workflowOwner = RALPH
preferredPlatform = geminigen | googleflow | xiaoyunque | ...
sourceGeneId = selected ranked gene id, when a reusable gene exists
genomeSignature = standard RetentionGenome JSON
```

From that point the existing `RalphLoopOrchestrator` owns the production chain:

```text
PLANNED -> GENERATING -> GENERATED_ASSET
```

Generation uses the existing platform adapters and extension relay described in `VIDEO_EXTENSION_DOWNLOAD_ARCHITECTURE.md`.

Before insertion, the decide layer now reads `viral_genes`, `gene_fitness`, and recent failure summaries. It ranks active genes, filters pruned genes, applies failure mutation, compiles a retention directive, and appends that directive to the next `videoPrompt`.
The retention genome is then forced to the strict timing profile used by the current protocol:

```json
{
  "hookWindowSeconds": 0.8,
  "patternInterruptSecond": 1.2,
  "payoffSecond": 6,
  "averageShotDurationSeconds": "<= 2.0",
  "cutFrequency": "surge",
  "introFps": 60,
  "peakFps": 60,
  "captionDensity": "high"
}
```

## ACT II

After `GENERATED_ASSET`, `RalphLoopOrchestrator` uploads through `MatrixUploader`:

```text
GENERATED_ASSET -> UPLOADING_DOM -> PUBLISH_VERIFYING -> PUBLISHED
```

Public verification first uses YouTube oEmbed and then falls back to Playwright watch-page verification.
Scheduled uploads enter `SCHEDULED` first; once `scheduledAtUtc` is due, `RalphLoopOrchestrator` moves them into `PUBLISH_VERIFYING` without requiring `YouTubeSyncWorker`.

Before upload, every generated file now passes `VideoAssetQualityService`:

```text
localVideoPath exists
size >= 100 KB
size <= 250 MB
container header is mp4/webm
sha256 assetHash recorded
duplicate active assetHash blocked before upload:
  UPLOADING_DOM
  SCHEDULED
  PUBLISH_VERIFYING
  PUBLISHED
  UPLOAD_CONFIRMED
  STUDIO_PROCESSING
ffprobe metadata when available:
  video stream exists
  9:16 vertical aspect ratio
  duration between 8 and 10 seconds by default
  width / height / duration / codec recorded in assetQualityJson
```

The ffprobe layer is fail-open by default when the local machine has no `ffprobe` binary, and fail-closed in production strict mode:

```text
REQUIRE_STRICT_VIDEO_PROBE=true
```

With strict probe enabled, a missing or broken `ffprobe` binary marks the asset as failed with `ffprobe_unavailable`, so no unverified video can enter upload.

If the quality gate fails, upload is blocked and the manifest is moved back to a retryable generation failure state with:

```text
assetQualityStatus
assetQualityJson
assetHash
errorCategory = QUALITY_GATE
nextRetryAt
```

Runtime failures are classified by `ErrorSelfHealingService`:

```text
PLATFORM_BUSY -> retry with exponential backoff
NETWORK -> retry with exponential backoff
SELECTOR_DRIFT -> retry with semantic selector diagnostics
QUALITY_GATE -> regenerate asset
AUTH_REQUIRED -> stop for manual authentication
UNKNOWN -> single bounded retry
```

## AMPLIFY

This project implements amplification as compliant owner-channel launch engagement:

- owner comment
- pin owner comment
- scheduled publish/comment timing through manifest state

It does not implement fake engagement, hidden deception, or algorithm-cheating comment behavior. The verified hard gate is:

```text
ownerCommentStatus = POSTED
pinnedCommentStatus = POSTED
learningStatus = COMPLETED
or
learningStatus = INSUFFICIENT_SAMPLE + learningDueAt scheduled
```

Secondary comment swarm behavior is hard-disabled. Environment variables cannot reopen it; the persisted compliance state is:

```text
growthComplianceStatus = OWNER_ONLY
growthComplianceNotes = owner-authenticated comment and pin only
ghostCommentStatus = SKIPPED
```

`DopamineService.deployGhostFleet(...)` is also blocked at the service boundary and returns `0`, so legacy scripts or orchestrator paths cannot bypass the owner-only growth policy.
Standalone legacy entrypoints now hard-refuse execution: `scripts/ghostfleet_attack.ts`, `scripts/batch_login.ts`, `scripts/login_ghost_profiles.ts`, `scripts/auto_login.ts`, `scripts/fix_and_ignite.ts`, `scripts/ignite_and_observe.ts`, and `scripts/final_manifest.ts`.

The regression preflight is:

```text
npm run test:e2e:growth-compliance
```

It verifies that secondary-account scripts exit with hard-refusal code `2`, `package.json` no longer exposes `login:ghost`, `DopamineService.deployGhostFleet(...)` returns `0`, and `GhostCommenter.dispatchSwarm(...)` is a no-op.

## LEARN / EXPERIMENTS

Learning is no longer an immediate single-sample pruning pass. `ManifestLearningService` records the current sample state and only updates final gene fitness once the sample is statistically usable.

For published YouTube videos, the learning pass now prefers direct Studio telemetry before public proxy telemetry:

```text
ManifestLearningService
-> StudioAnalyticsService
-> StudioDomAnalyticsAgent
-> AskStudioAgent
-> SensoryObserver public watch-page fallback
-> retention_snapshots
-> LearningConfidenceService
-> gene_fitness
```

`StudioAnalyticsService` first opens the authenticated YouTube Studio surface and scrapes visible DOM metrics without asking the AI panel. `StudioDomAnalyticsAgent` tries video analytics URLs, then the channel dashboard latest-video card, and rejects script-polluted Studio error pages so hidden initialization JSON cannot be misread as metrics.
If direct DOM collection has no usable values, the service asks YouTube Studio through `AskStudioAgent` for video-specific metrics by title, URL, and video ID. It extracts direct values for views, likes, comments, APV, retention, first-hour velocity, Shorts Feed share, rewatch ratio, first-3s hold, and completion rate. If both Studio paths are disabled or unavailable, the learner falls back to `SensoryObserver` public watch-page telemetry.
Controlled Ask Studio fallback payloads are explicitly ignored by this service, so a UI failure cannot be stored as Studio telemetry.

Video-level feedback now persists the direct Studio dimensions in `retention_snapshots`:

```text
telemetrySource
firstHourVelocity
shortsFeedShare
rewatchRatio
studioMetricConfidence
rawTelemetryJson
```

The current sampling windows are:

```text
T_15M
T_1H
T_3H
T_24H
T_48H
MATURE
```

Each feedback pass writes:

```text
learningStatus = PROCESSING | INSUFFICIENT_SAMPLE | COMPLETED | FAILED
learningSampleStatus = INSUFFICIENT_SAMPLE | SCORABLE
learningConfidence
learningSampleSize
learningWindow
learningDueAt
```

If confidence is below the scoring threshold, the source gene is marked `testing` instead of `pruned`. `RalphLoopOrchestrator` requeues the manifest after `learningDueAt`, so early 0-view/low-view data no longer destroys a prompt gene.
Low-confidence samples also cannot create new viral genes. `ManifestLearningService` only calls viral gene extraction after `LearningConfidenceService` marks the sample `SCORABLE`.
Public watch-page telemetry is treated as a proxy only: when YouTube does not expose a readable view count, `SensoryObserver` sets public APV to `0` instead of inflating it from misread like/comment controls.

Every evolution-created manifest now has experiment attribution:

```text
experimentId = EXP_<channelId>_<yyyymmdd>
experimentArm = selected sourceGeneId, or platform/signal fallback
```

The experiment summary endpoint is:

```text
GET /api/ypp/experiments
```

It computes per-arm:

```text
total
generated
published
qualityPassed
learningComplete
insufficientSample
failed
avgConfidence
avgSampleSize
avgRetention
winRate
recommendation = PROMOTE | KEEP_TESTING | PAUSE
```

Long-term operation is exposed through `OperationalControlService`:

```text
GET  /api/ypp/operations
GET  /api/ypp/operations/dashboard
POST /api/ypp/operations/tick
POST /api/ypp/metadata/backfill
```

Before a real generation/upload run, execute the platform readiness preflight:

```text
npm run test:e2e:video-preflight
```

The platform preflight is default-route aware. `DEFAULT_VIDEO_PLATFORM` defaults to `geminigen`; that generation profile and `youtube_upload_karen_ai` are hard requirements. Other configured generation surfaces, such as Google Flow or Seedance, remain visible in the report as optional probes and do not block the KAREN_AI GeminiGen main route while they are out of quota or require review.

Before a real upload run, execute the upload runtime preflight:

```text
npm run test:e2e:upload-preflight
```

For a specific manifest, pass the manifest id as a positional argument:

```text
npm run test:e2e:upload-preflight -- <manifestId>
```

It writes a machine-readable report under:

```text
.runtime/upload-runtime-preflight/
```

The preflight checks:

```text
ffprobe availability and strict-probe mode
GENERATED_ASSET quality reports
duplicate active assetHash collisions
metadata contract audit/blocked state
auth, quality, and retry backlog blockers
```

`ready=true` means the local queue has no known upload blockers. The project includes a local `@ffprobe-installer/ffprobe` binary and still honors `FFPROBE_PATH` when an operator wants to pin a system binary. Production strict mode should set:

```text
REQUIRE_STRICT_VIDEO_PROBE=true
```

With strict probe enabled, the preflight should report:

```text
ffprobe: PASS ffprobe is available for 9:16 and duration verification.
```

`scripts/e2e_asset_publish_feedback.ts` also repeats the critical local gates before opening YouTube Studio:

```text
VideoAssetQualityService.inspect(localVideoPath)
active assetHash duplicate check
ShortsMetadataContractService.validate(...)
ShortsMetadataContractService.repair(...) when the contract is repairable
title <= 80 + suspense signal + emoji
required Shorts tags
required playlists
Altered Content = YES
description CTA + AI disclosure
future schedule for upload runs
```

If the asset gate fails or the metadata contract cannot be repaired, the script stops before browser upload and writes the failure into the manifest/report. Resume mode for already-published videos skips the future-schedule requirement so delayed feedback can continue after publication.

The operations snapshot reports:

```text
generatedAssets
generationRetryDue
uploadRetryDue
learningDue
learningWaiting
nextLearningDueAt
authRequired
qualityBlocked
metadataBlocked
metadataAuditDue
platformBusyBacklog
selectorDriftBacklog
compliantGrowthOnly
promotedArms
pausedArms
keepTestingArms
nextAction
```

`POST /api/ypp/operations/tick` is intentionally narrow and auditable:

```text
metadataAuditDue rows
-> PASSED / REPAIRED / FAILED metadata contract audit state

UPLOAD_FAILED + retryable error + nextRetryAt due + local asset exists
-> GENERATED_ASSET / QUEUED_FOR_UPLOAD_RETRY

PUBLISHED + INSUFFICIENT_SAMPLE + learningDueAt due
-> PENDING / QUEUED_FOR_DELAYED_FEEDBACK
```

`POST /api/ypp/metadata/backfill` is the legacy queue audit path. It scans rows with missing or failed `metadataContractStatus`, validates the Shorts metadata contract, and either marks the row:

```text
PASSED
-> metadata already satisfies title / tags / playlists / altered-content / schedule rules

REPAIRED
-> metadata fields were normalized and metadataRepairJson records changedFields

FAILED
-> repair could not satisfy the contract and failedIds is returned
```

The backfill route does not upload or publish. It only makes old queue rows auditable and visible in the GUI before the normal orchestrator decides the next action.
Automated E2E can call it with `{ "dryRun": true }` to verify the route contract without mutating the live queue.
`metadataAuditDue` is reported separately from `metadataBlocked`: audit due means old rows need contract classification, while blocked means an upload already failed because the contract was invalid.

`RalphLoopOrchestrator` calls the same operation tick at the start of every loop, so delayed learning and retryable upload failures re-enter the queue without a human clicking the GUI.
`learningDue` means a delayed feedback pass is ready to requeue now. `learningWaiting` means a published video is intentionally waiting for the next statistical window, and `nextLearningDueAt` is the earliest scheduled retry time.

`GET /api/ypp/operations/dashboard` powers the GUI Ops Dashboard V1. It returns:

```text
snapshot
-> operations counters and nextAction

riskBuckets
-> category
-> count
-> nextAction
-> latestManifestId
-> latestError

timelines
-> latest manifests
-> synthetic Plan / Generate / Quality / Upload / Publish / Comment / Learn state
```

## FEEDBACK DASHBOARD

Fleet feedback data is exposed through production Express routes before the Vite SPA fallback:

```text
GET  /api/fleet/status
POST /api/fleet/add
POST /api/fleet/fund
POST /api/fleet/resuscitate
GET  /api/fleet/retention/:channelId
GET  /api/fleet/genome-ranking/:channelId
GET  /api/fleet/pruned-genomes
GET  /api/fleet/failure-immunity/:channelId
```

The dashboard reads `retention_snapshots`, `viral_genes`, and `gene_fitness` to show:

- latest retention telemetry from published videos
- active ranked genomes
- pruned genomes with failure reasons
- failure mutation state for the next generation cycle

## GUI Control Plane

The GUI now exposes the same closed-loop state through `PublishPlan`:

```text
Plan row
-> Generate Asset
-> Publish
-> Resume Feedback
-> YouTube link
-> upload progress
-> owner comment / pinned comment
-> learningStatus
-> sourceGeneId
-> geneFitnessStatus
-> RetentionGenome preview
-> experiment arm summary
-> asset quality state
-> error category / next retry
-> learning confidence / learning window
-> compliance growth status
-> operations snapshot / next action
-> waiting feedback count / next feedback due time
-> metadata contract status / repair audit JSON
-> metadata audit due counter
-> feedback telemetry bars for VPH, Shorts Feed, Rewatch, retention, Studio confidence
```

There is also a dedicated Ops Dashboard page in the top navigation:

```text
Ignite | Fleet | Plan | Ops
```

Ops Dashboard V1 contains:

```text
Overview
-> nextAction
-> generated assets
-> due upload retries
-> due generation retries
-> due learning passes
-> waiting learning passes
-> next learning due time
-> auth required
-> quality blocked
-> promoted / paused experiment arms
-> visual health score ring
-> closed-loop flow funnel

Risk Center
-> grouped risk buckets
-> recommended action per bucket
-> latest manifest and error sample
-> risk heat bars

Task Timeline
-> latest manifests
-> Plan / Generate / Quality / Upload / Publish / Comment / Learn strip
-> completion progress bar
-> experiment attribution
```

The Plan page experiment cards also include visual metric bars for:

```text
winRate
avgConfidence
```

The row actions are queueing endpoints. They do not run long browser automation inside the HTTP request; they hand ownership back to `RalphLoopOrchestrator` and the Plan page polls `/api/ypp/plan`.

The full E2E script no longer clears active live manifests by default. It reports active queue rows and preserves them unless this explicit destructive test flag is set:

```text
E2E_CLEAR_STALE_QUEUE=true
```

Without that flag, generated assets, uploads, scheduled videos, and publish-verification rows remain untouched.

```text
POST /api/ypp/plan/:id/generate
POST /api/ypp/plan/:id/publish
POST /api/ypp/plan/:id/feedback
POST /api/ypp/operations/tick
POST /api/ypp/metadata/backfill
```

`GET /api/ypp/plan` now includes closed-loop fields:

```text
localVideoPath
assetBytes
assetQualityStatus
assetHash
errorCategory
nextRetryAt
growthComplianceStatus
experimentId
experimentArm
sourceGeneId
genomeSignature
learningStatus
learningSampleStatus
learningConfidence
learningSampleSize
learningWindow
learningDueAt
tags
playlists
alteredContent
metadataContractStatus
metadataRepairJson
metadataRepairedAt
geneFitnessStatus
geneFitness
```

`retention_snapshots` and `gene_fitness` are now part of the boot-time SQLite schema, so learning feedback can be recorded and read without manual table creation.

The next evolution run consumes that same feedback:

```text
retention_snapshots / gene_fitness
-> ranked active genes
-> selected sourceGeneId
-> failureTags from pruned genes
-> mutated RetentionGenome
-> videoPrompt retention directive
-> next PLANNED manifest
```

## API Example

```json
{
  "channelId": "KAREN_AI",
  "preferredPlatform": "geminigen",
  "collectSense": true,
  "createManifest": true,
  "contentProviderSequence": ["Arena", "Gemini", "AskStudio"]
}
```

For deterministic tests, pass `senseResponses` and set `collectSense` to `false`.
Pass `rawPlan` to validate DECIDE parsing and Manifest creation without calling an external AI provider.

## Verification

Current automated proof:

```text
npx vitest run tests/unit/videoAssetQualityService.test.ts tests/unit/errorSelfHealingService.test.ts tests/unit/learningConfidenceService.test.ts tests/unit/manifestLearningService.test.ts tests/unit/extensionVideoRelayRoutes.test.ts tests/integration/publishPlanRoutes.test.ts tests/integration/evolutionFeedbackLoop.test.ts
npm run build
node --max-old-space-size=12288 ./node_modules/typescript/bin/tsc --noEmit --pretty false
npx playwright test tests/e2e/frontend.spec.ts --project=msedge

# Broader regression commands:
npm run test:e2e:evolution-feedback
npx vitest run tests/integration/fleetRoutes.test.ts
npm run test:integration
```

Latest result:

```json
{
  "evolutionFeedbackHarness": "PASSED",
  "geminigenGeneratedAsset": "PASSED",
  "geminigenPublishFeedbackLoop": "PASSED",
  "evolutionFeedbackLoop": "1 passed",
  "fleetRoutes": "6 passed",
  "integration": "16 passed",
  "ralphLoopSchedule": "3 passed",
  "frontendE2E": "11 passed",
  "typescript": "PASS",
  "assetQualityService": "2 passed",
  "errorSelfHealingService": "3 passed",
  "learningConfidenceService": "2 passed",
  "manifestLearningService": "1 passed",
  "publishPlanRoutes": "14 passed",
  "experimentEndpoint": "PASSED"
}
```

Latest long-term operations proof:

```json
{
  "operationsEndpoint": "PASSED",
  "operationsTick": "PASSED",
  "opsDashboardEndpoint": "PASSED",
  "learningWaiting": "PASSED",
  "nextLearningDueAt": "PASSED",
  "typescript": "PASS",
  "build": "PASS",
  "frontendE2E": "11 passed",
  "opsVisualHealthRing": "PASSED",
  "opsVisualFunnel": "PASSED",
  "opsRiskHeatbar": "PASSED",
  "opsTimelineProgress": "PASSED"
}
```

Latest strict-real KAREN_AI delayed-scoring state:

```json
{
  "manifestId": "EVOLVE_PLAN_1777371249265_561eb3",
  "youtubeUrl": "https://youtu.be/Elz_out4nc0",
  "youtubeVideoId": "Elz_out4nc0",
  "publicOEmbedTitle": "Wait! This glowing cube changes every second 😱",
  "publicOEmbedAuthor": "Mark Bobl | Karen vs AI",
  "status": "PUBLISHED",
  "youtubeStatus": "PUBLISHED",
  "commentStatus": "POSTED",
  "ownerCommentStatus": "POSTED",
  "pinnedCommentStatus": "POSTED",
  "ghostCommentStatus": "NOT_REQUESTED",
  "learningStatus": "INSUFFICIENT_SAMPLE",
  "learningSampleStatus": "INSUFFICIENT_SAMPLE",
  "learningConfidence": 0.338,
  "learningSampleSize": 8,
  "learningWindow": "T_24H",
  "latestTelemetrySource": "STUDIO_ANALYTICS",
  "latestStudioViews": 8,
  "latestStudioComments": 2,
  "latestStudioLikes": 1,
  "latestStudioAverageViewDuration": "0:09",
  "latestStudioAvdPercent": 100,
  "latestStudioMetricConfidence": 0.65,
  "publishedAt": "2026-04-30T06:17:37.514Z",
  "nextLearningDueAt": "2026-05-01T06:17:37.514Z",
  "sourceGeneId": "E2E_GENE_KAREN_AI",
  "geneFitnessStatus": "testing"
}
```

Latest strict-real KAREN_AI proof:

```json
{
  "manifestId": "EVOLVE_PLAN_1777380360997_894579",
  "platform": "geminigen",
  "assetPath": "G:\\MCN Fleet\\workspace\\videos\\geminigen_EVOLVE_PLAN_1777380360997_894579_720a5a.mp4",
  "assetBytes": 5098577,
  "youtubeUrl": "https://youtu.be/YLIToPCF31o",
  "youtubeVideoId": "YLIToPCF31o",
  "publicOEmbedTitle": "E2E Asset Publish Feedback 2026-04-28T13-18-59-913Z",
  "publicOEmbedAuthor": "Mark Bobl | Karen vs AI",
  "status": "PUBLISHED",
  "youtubeStatus": "PUBLISHED",
  "commentStatus": "POSTED",
  "ownerCommentStatus": "POSTED",
  "pinnedCommentStatus": "POSTED",
  "learningStatus": "COMPLETED",
  "sourceGeneId": "E2E_GENE_KAREN_AI",
  "geneFitnessStatus": "pruned"
}
```

Reports:

```text
.runtime\evolution-feedback-live\evolution_feedback_live_EVOLVE_PLAN_1777380360997_894579_2026-04-28T12-49-09-267Z.json
.runtime\asset-publish-feedback\asset_publish_feedback_EVOLVE_PLAN_1777380360997_894579_2026-04-28T13-29-40-032Z.json
```

The default harness mode validates the feedback bridge without generating or publishing:

```text
Evolution run
-> manifest created
-> sourceGeneId persisted
-> standard RetentionGenome persisted
-> retention/failure directives injected into videoPrompt
-> manifest isolated as E2E_VALIDATED so RalphLoop cannot publish it accidentally
```

For strict-real execution, explicitly opt in:

```powershell
npx tsx scripts/e2e_evolution_feedback_live.ts --generate --platform geminigen
npx tsx scripts/e2e_evolution_feedback_live.ts --generate --platform geminigen --publish
```

Use the direct `npx tsx` form when passing flags; it avoids npm argument-forwarding ambiguity on Windows.

# Video Extension Download Relay

For the full `SENSE -> DECIDE -> ACT -> AMPLIFY` evolution workflow, see `docs/EVOLUTION_CLOSED_LOOP_WORKFLOW.md`.

## Scope

GeminiGen and LMArena video retrieval is extension-driven browser automation. The platform treats those sites as user-operated web surfaces and does not depend on official generation APIs for result download.
For KAREN_AI strict-real generation, the current primary route is GeminiGen with `geminigen` as the default `preferredPlatform`. Google Flow remains supported by adapter code, but it is not the main route while the account has no usable generation quota.

The readiness check follows the same route contract. `npm run test:e2e:video-preflight` blocks only on the default required generation platform (`DEFAULT_VIDEO_PLATFORM`, default `geminigen`) and the KAREN_AI YouTube upload profile. Backup generation platforms are reported as optional readiness signals.

Upload readiness uses the bundled `@ffprobe-installer/ffprobe` binary unless `FFPROBE_PATH` is set. This allows `REQUIRE_STRICT_VIDEO_PROBE=true` to enforce 9:16 and duration checks without depending on a globally installed ffprobe.

## Runtime Path

1. The React console opens a generation URL with a correlation parameter such as `manifestId`, `jobId`, or `promptId`.
2. The Chrome extension injects into GeminiGen/LMArena result pages.
3. The generation content script observes completion through three ordered strategies:
   - DOM polling for `video`, `source`, download links, and media-like anchors.
   - Page-context interception of console output, `fetch`, `XMLHttpRequest`, and resource timing entries.
   - Same-origin history/result page polling when the active page reports an error or stays incomplete.
4. The extension downloads the resolved media URL in the background service worker when possible.
5. Blob URLs are resolved in the content script because they are scoped to the source page.
6. The result is normalized into a Base64 payload and relayed to the React console tab.
7. The React console posts the payload to `/api/extension/video-result`, where the server validates and writes the MP4/WebM into `workspace/videos`.
8. After the app acknowledges receipt, the extension closes the source generation tab.

## Message Contract

```json
{
  "type": "GEMINI_VIDEO_RESULT",
  "manifestId": "manifest-123",
  "source": "dom|log|network|history|blob",
  "sourceUrl": "https://cdn.example/video.mp4",
  "mimeType": "video/mp4",
  "base64": "AAAA...",
  "createdAt": "2026-04-27T00:00:00.000Z"
}
```

The extension also emits candidate messages internally:

```json
{
  "type": "GEMINI_VIDEO_CANDIDATE",
  "url": "https://cdn.example/video.mp4",
  "source": "log|network|resource"
}
```

## Failure Handling

- DOM polling runs on a fixed interval and deduplicates candidate URLs.
- Network/log candidates are accepted even when the platform UI is stuck.
- History polling is bounded and only scans same-origin HTML for media URLs.
- Base64 transfer is acknowledged by the React app before generation tab cleanup.
- The server rejects non-video MIME types, invalid Base64, and payloads over the configured size limit.

## Current Implementation Boundary

The checked-in extension is a relay skeleton with platform-agnostic extraction heuristics. It does not hard-code brittle GeminiGen or LMArena private selectors. Platform-specific selectors should be added only after live DOM capture verifies them.

Before any generated prompt reaches GeminiGen, `ClosedLoopEvolutionService` now applies `ViralProtocolValidator`:

- hook by 0.8 seconds, never later than 1.0 second
- pattern interrupt target 1.2 seconds
- max shot duration 2.5 seconds
- payoff between 4.5 and 7.5 seconds
- 8-9 second total runtime
- strict seamless loop
- only allowed lo-fi real-world aesthetics and generic adult/unbranded-device subjects
- hard blocklist for minors, public figures, protected-group references, politics/police/protests, severe crime, weapons, blood/gore, fatal harm, brands/IP, cinematic style, and studio lighting

## Verified Publish Feedback Loop

After a generation result reaches `GENERATED_ASSET`, the strict-real publish loop is:

1. `GENERATED_ASSET`
   - `localVideoPath` points to a real MP4/WebM under `workspace/videos`.
   - `processingStatus = ASSET_READY`.
2. YouTube upload
   - `MatrixUploader` opens the channel profile under `.playwright-fleet/profile_<channelId>`.
   - The asset is uploaded through YouTube Studio.
   - If Studio shows a content-check confirmation, `ALLOW_YOUTUBE_PUBLISH_ANYWAY=true` is required before automation clicks it.
3. Public verification
   - The upload must return a real `youtubeUrl` and `youtubeVideoId`.
   - `RalphLoopOrchestrator` first checks YouTube public oEmbed because it does not require an API token and is more stable than anonymous headless watch-page rendering.
   - If oEmbed is unavailable, the verifier falls back to opening the public watch page and checking that the page is not unavailable/private.
   - Success writes `status = PUBLISHED` and `youtubeStatus = PUBLISHED`.
4. Owner comment and pin
   - `AutoCommentService` opens the public watch page with the owner channel profile.
   - A comment is only treated as posted after a matching `ytd-comment-thread-renderer` appears.
   - Existing matching comments are reused so retries do not duplicate owner comments.
   - Pinning targets the matching comment thread, then writes `pinnedCommentStatus`.
5. Learning feedback
   - `ManifestLearningService.observePublishedManifest` observes the public video URL.
   - `SensoryObserver` uses `waitUntil: commit` for YouTube pages because long-lived YouTube requests make `networkidle` unreliable.
   - Scorable samples write `learningStatus = COMPLETED`.
   - Low-confidence samples write `learningStatus = INSUFFICIENT_SAMPLE`, keep the source gene in `testing`, and schedule the next pass through `learningDueAt`.

The main `RalphLoopOrchestrator` now owns the post-publish closure:

```text
PLANNED
  -> GENERATING
  -> GENERATED_ASSET
  -> UPLOADING_DOM
  -> PUBLISH_VERIFYING
  -> PUBLISHED
  -> owner comment / pin
  -> secondary comments disabled; owner-authenticated comment and pin only
  -> learning feedback
```

## Strict-Real E2E Command

Use the asset publish feedback harness when the video file already exists:

```powershell
$env:HEADLESS='false'
$env:ALLOW_YOUTUBE_PUBLISH_ANYWAY='true'
npm run test:e2e:asset-publish-feedback -- <manifestId>
```

The harness is resumable:

- If the manifest is still `GENERATED_ASSET`, it uploads the local asset.
- If the manifest is already `PUBLISHED` with `youtubeUrl` and `youtubeVideoId`, it skips upload and resumes from public verification, owner comment, pin, and learning.
- Use `--force-upload` only when intentionally creating a new YouTube upload from the same asset.

## Latest Real Verification

The latest KAREN_AI GeminiGen strict-real proof point used:

```json
{
  "manifestId": "EVOLVE_PLAN_1777380360997_894579",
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
  "learningStatus": "COMPLETED | INSUFFICIENT_SAMPLE",
  "learningDueAt": "next retry timestamp when sample is insufficient",
  "sourceGeneId": "E2E_GENE_KAREN_AI"
}
```

Report path:

```text
.runtime\asset-publish-feedback\asset_publish_feedback_EVOLVE_PLAN_1777380360997_894579_2026-04-28T13-29-40-032Z.json
```

The current strict-real proof point used:

```json
{
  "manifestId": "EVOLVE_PLAN_1777371249265_561eb3",
  "assetPath": "G:\\MCN Fleet\\workspace\\videos\\geminigen_EVOLVE_PLAN_1777371249265_561eb3_881159.mp4",
  "assetBytes": 2070712,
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
  "learningConfidence": 0.086,
  "learningSampleSize": 0,
  "learningWindow": "T_3H",
  "nextLearningDueAt": "2026-04-30T09:17:37.514Z",
  "geneFitnessStatus": "testing"
}
```

Report path:

```text
.runtime\asset-publish-feedback\asset_publish_feedback_EVOLVE_PLAN_1777371249265_561eb3_2026-04-30T08-06-51-078Z.json
```

`RalphLoop` publish verification was verified with a `PUBLISH_VERIFYING` manifest clone. It used YouTube oEmbed for `https://youtu.be/F4_HTox5Aa8` and moved the row to `PUBLISHED` without YouTube API token dependency.

`RalphLoop` learning handoff was also verified with a published manifest clone. It moves `learningStatus` from `PENDING` to `PROCESSING` and then either to `COMPLETED` for scorable samples or to `INSUFFICIENT_SAMPLE` with `learningDueAt` for delayed scoring.

The feedback dashboard API is now registered as production Express routes, not test-only mirrored handlers. `tests/integration/fleetRoutes.test.ts` directly mounts `registerFleetRoutes` and covers status, add, retention telemetry, genome ranking, pruned genomes, and failure-immunity mutation state.

The evolution feedback bridge is now wired into new plan creation. `ClosedLoopEvolutionService` selects a ranked active gene when available, writes `sourceGeneId`, stores a standard `RetentionGenome` in `genomeSignature`, injects the compiled retention directive into `videoPrompt`, and carries pruned-gene failure tags forward as failure-immunity constraints. `ManifestLearningService` safely ignores legacy non-genome signatures and falls back to a generated genome when needed.

`MatrixUploader` upload completion waiting is configurable through `E2E_YOUTUBE_UPLOAD_TIMEOUT_MS`; the default is now 30 minutes to avoid false failure on slow YouTube Studio uploads.

Use `npm run test:e2e:evolution-feedback` to validate this bridge without generating or publishing. Use direct `tsx` invocation for strict-real flags on Windows:

```powershell
npx tsx scripts/e2e_evolution_feedback_live.ts --generate --platform geminigen
npx tsx scripts/e2e_evolution_feedback_live.ts --generate --platform geminigen --publish
```

`--publish` is intentionally explicit because the KAREN_AI channel is configured for public upload validation.

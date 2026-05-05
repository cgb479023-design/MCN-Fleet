# Strict-Real E2E Readiness Audit

Audit date: 2026-05-02

This document records the current strict-real readiness contract for the KAREN_AI closed loop:

```text
Sense -> Decide -> Generate asset -> Upload/Schedule YouTube -> Owner comment/pin -> Feedback -> Gene fitness -> Next plan
```

## Current Status

The code path is strict-real ready when these gates pass:

```text
npm run test:e2e:readiness
npm run test:e2e:frontend
npm run lint
node --max-old-space-size=12288 ./node_modules/typescript/bin/tsc --noEmit --pretty false
npm run build
```

The readiness gate includes:

```text
AskStudio + KAREN_AI owner profile authorization
default video platform readiness, default geminigen
KAREN_AI YouTube upload profile readiness
strict ffprobe asset-probe availability
growth-compliance hard gate
```

## Required Runtime Defaults

`.env`, `.env.example`, and `.env.strict-real` must keep these defaults:

```text
DEFAULT_VIDEO_PLATFORM=geminigen
REQUIRE_STRICT_VIDEO_PROBE=true
E2E_ALLOW_SYNTHETIC_VIDEO=false
E2E_ALLOW_GHOST_UPLOAD=false
E2E_FORCE_PLAN_FALLBACK=false
E2E_DISABLE_GHOST_COMMENTS=true
E2E_SKIP_PHYSICAL_UPLOAD=false
E2E_SKIP_YT_VERIFY=false
E2E_ALLOW_DB_STATUS_FALLBACK=false
```

`test:e2e:growth-compliance` fails if any environment default reopens synthetic video, ghost upload, forced fallback planning, or secondary comment automation.

## Owner-Only Growth Policy

Secondary-account comment automation is disabled. This is an intentional compliance boundary, not a missing feature.

The only supported launch engagement path is:

```text
ownerCommentStatus = POSTED
pinnedCommentStatus = POSTED
growthComplianceStatus = OWNER_ONLY
ghostCommentStatus = SKIPPED
```

The following legacy scripts are hard-refusal entrypoints:

```text
scripts/ghostfleet_attack.ts
scripts/batch_login.ts
scripts/login_ghost_profiles.ts
scripts/auto_login.ts
scripts/fix_and_ignite.ts
scripts/ignite_and_observe.ts
scripts/final_manifest.ts
```

## Platform Contract

`DEFAULT_VIDEO_PLATFORM` defaults to `geminigen`.

`npm run test:e2e:video-preflight` blocks on:

```text
geminigen
youtube_upload_karen_ai
```

Backup generation surfaces such as Google Flow and Seedance are reported as optional probes. They do not block the GeminiGen main route unless `DEFAULT_VIDEO_PLATFORM` is changed to that platform.

## Asset Quality Contract

Generated assets must pass:

```text
local file exists
100 KB <= size <= 250 MB
mp4 or webm container
sha256 assetHash recorded
no active duplicate assetHash
ffprobe video stream present
9:16 vertical aspect ratio
8-10 second duration by default
```

The project includes `@ffprobe-installer/ffprobe`, and `FFPROBE_PATH` can override it.

## Remaining External Conditions

The code can verify but cannot manufacture these external conditions:

```text
Ask Studio panel must remain accessible in the authenticated Studio profile.
GeminiGen account must have generation quota and return a downloadable video.
KAREN_AI YouTube Studio upload flow must remain authenticated and not blocked by manual review.
Public YouTube publish verification depends on YouTube returning an oEmbed or readable watch page after upload.
Learning quality depends on enough real post-publish sample size; low-confidence samples intentionally remain INSUFFICIENT_SAMPLE until due.
```

If any of these fail, the correct system state is a visible blocker such as `AUTH_REQUIRED`, `QUALITY_GATE`, `PLATFORM_BUSY`, `SELECTOR_DRIFT`, `METADATA_CONTRACT`, or `INSUFFICIENT_SAMPLE`, not a simulated success.

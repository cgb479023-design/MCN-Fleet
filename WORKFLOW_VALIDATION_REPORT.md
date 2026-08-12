# Workflow Deep Validation Report

Date: 2026-05-05 (UTC)
Source of truth: `REPORT_PRODUCTION_READINESS.md`

## Scope
Validate end-to-end automation feasibility for this flow:
1. React calls Ask Studio to generate publish plan.
2. System calls video models (GeminiGen/Google Vids/Google Flow/Veo API direct) to generate videos.
3. System uploads videos to YouTube Studio and waits for 100% upload.
4. System sets scheduled publish date/time from React plan.
5. System syncs `scheduled` status back to React plan queue.
6. System keeps relay publishing queue running.
7. At publish time, system syncs `published` status back to React plan.
8. System triggers owner-first comment and sockpuppet comments; syncs comment state to plan.

## Verification Matrix

| Stage | Evidence in report | Validation result | Residual risk |
|---|---|---|---|
| Plan generation from React | Package A `IgnitePanel`, `PublishPlan` stable | PASS (documented architecture path) | API contract docs missing |
| Multi-model generation routing | `VideoGenerationService` marked stable and used by orchestrator | PASS (service present) | Platform-specific edge tests missing |
| YouTube Studio automated upload | `MatrixUploader` stable with DOM automation and circuit breaker | PASS with caveat | UI variability + pre-auth browser state required |
| Wait-for-upload-complete gate | `MatrixUploader` described as upload automation module | PARTIAL PASS | No explicit “100% progress assertion test” documented |
| Schedule publish from plan date/time | Pipeline state includes `SCHEDULED` and publish transitions | PASS | No full authenticated E2E proof documented |
| Sync `scheduled` -> React plan | DB as single source + PublishPlan real queue state | PASS | API docs absent, external integration friction |
| Queue relay continuation | RalphLoop orchestrator with leases and interval loop | PASS | Lease failure edge tests missing |
| Sync `published` -> React plan | State machine includes `PUBLISHED`, learning step | PASS | Transient failures may require manual recovery |
| First comment automation | `AutoCommentService` listed in dependency tree; growth compliance owner-only comments implemented | PASS (owner comment) | “vest/sockpuppet” explicitly listed as unsupported |
| Comment state sync to plan | Not explicitly documented in readiness report | FAIL (unproven) | Needs explicit schema/API/status lifecycle implementation |

## Hard Blocks vs. Your Target Workflow

### Blockers that prevent full “hands-off” completion today
1. Browser authenticated state must be manually prepared before YouTube upload automation can run.
2. Multi-account/sockpuppet (“马甲”) comment automation is explicitly not supported.
3. Missing API documentation for `/api/ypp/*` makes reliable external automation orchestration brittle.
4. No documented automated rollback for publish failures; manual intervention remains part of operations.

### Near-blockers (works but reliability not yet production-hard)
1. MatrixUploader depends on changing YouTube UI selectors.
2. Circuit breaker state is in-memory (resets on restart).
3. E2E full pipeline tests are incomplete due to auth/runtime constraints.

## Deterministic Acceptance Gates (recommended)

### Gate A: Plan Creation Contract
- Verify React -> backend payload schema and persistence row creation.
- Enforce idempotent plan creation key.

### Gate B: Asset Generation Contract
- For each provider adapter, require deterministic output contract:
  - video url/path
  - duration
  - resolution
  - checksum
- Fail closed if quality gate fails.

### Gate C: Upload Completion Contract
- Require explicit DOM signal + backend state transition guard:
  - `uploadProgress == 100`
  - YouTube checks complete
  - Schedule dialog accepted

### Gate D: Scheduling Contract
- Enforce timezone normalization and canonical UTC persistence.
- Persist schedule confirmation token/screenshot hash.

### Gate E: State Sync Contract
- `SCHEDULED` and `PUBLISHED` status must be event-sourced and replayable.
- React queue must subscribe/poll with monotonic version.

### Gate F: Comment Orchestration Contract
- Separate owner comment and sockpuppet comments into explicit finite states:
  - `COMMENT_PENDING`
  - `OWNER_COMMENTED`
  - `SOCKPUPPET_COMMENTED`
  - `COMMENT_FAILED`
- Today only owner comment path is evidenced; sockpuppet path remains a roadmap item.

## Overall Conclusion
The platform is close to a robust autonomous pipeline for plan -> generation -> upload -> schedule -> publish status sync, but **does not yet satisfy your full requested workflow** because sockpuppet comment automation and its state sync are not evidenced as implemented, and authenticated end-to-end upload publishing still needs manual browser-session preparation.

## Priority Action Plan (execution order)
1. Implement comment-state schema + API + UI rendering in PublishPlan.
2. Add explicit upload-100%-completed assertion and transition tests.
3. Add authenticated E2E smoke runner with reusable secure browser profile bootstrap playbook.
4. Introduce durable circuit-breaker persistence across restarts.
5. Publish `/api/ypp/*` OpenAPI spec and integration test harness.

# MCN Fleet GUI Architecture Analysis

## 1. Introduction and Scope

This document explains the current GUI architecture of MCN Fleet as it exists in the repository today. It is written for engineers who need to understand the real runtime structure, the major user-visible workflows, the backend contracts behind those workflows, and the current proof limits of the system.

Scope:
- the React entrypoint and app shell
- the three top-level operator views
- shared REST and WebSocket infrastructure
- GUI-visible backend endpoints and persistence handoff points
- fallback behavior, proof boundaries, and validation evidence

This document is intentionally evidence-based. It distinguishes:
- implementation-observed facts from source inspection
- runtime-validated behavior from `.runtime` artifacts
- recommendations from current-state description

## 2. Runtime Architecture Overview

### 2.1 Top-Level Structure

The GUI is a React single-page application with a finite top-level view controller rather than a router.

```mermaid
graph TB
    Main[main.tsx]
    App[App.tsx<br/>view controller]

    Ignite[IgnitePanel.tsx]
    Fleet[FleetDashboard.tsx]
    Plan[PublishPlan.tsx]
    Tree[LineageTree.tsx]

    Api[apiService.ts]
    Telemetry[useTelemetry.ts]

    Server[server/index.ts]
    Ralph[RalphLoopOrchestrator.ts]
    Learning[ManifestLearningService.ts]
    DB[databaseService.ts]

    Main --> App
    App --> Ignite
    App --> Fleet
    App --> Plan

    Ignite --> Api
    Ignite --> Telemetry
    Fleet --> Api
    Fleet --> Telemetry
    Plan --> Api
    Fleet --> Tree

    Api --> Server
    Telemetry --> Server
    Server --> Ralph
    Ralph --> Learning
    Ralph --> DB
    Learning --> DB
```

### 2.2 Entry and Navigation Ownership

`src/main.tsx` mounts the React tree in `StrictMode`. `src/App.tsx` is the sole top-level navigation owner. It holds local `view` state with three possible values:

- `ignite`
- `fleet`
- `plan`

Each value lazily loads one root panel:
- `IgnitePanel.tsx`
- `FleetDashboard.tsx`
- `PublishPlan.tsx`

This means:
- navigation authority is local to `App.tsx`
- there is no client router
- the app shell does not own business data
- each root panel owns its own data-fetching and page-level state

### 2.3 Shared Synchronization Model

The GUI uses two data channels:

1. REST snapshots through `src/services/apiService.ts`
   - used for commands and authoritative reads
   - throws on non-OK responses
   - broadcasts `neural-engine-error` as a browser custom event

2. WebSocket telemetry through `src/hooks/useTelemetry.ts`
   - connects to `/api/ws/logs`
   - exposes `logs` and `isConnected`
   - reconnects after 3 seconds on disconnect
   - optionally parses `[MEDIA]` payloads into image-bearing log entries

This split is central to the current architecture:
- REST is the main truth channel
- telemetry is the continuity and observability channel

## 3. Frontend Ownership Map

### 3.1 App Shell

Primary modules:
- `src/main.tsx`
- `src/App.tsx`

Responsibilities:
- boot the React tree
- render global navigation
- switch root views
- lazy-load panels behind `Suspense`

Non-responsibilities:
- no backend orchestration
- no queue ownership
- no fleet-state ownership

### 3.2 IgnitePanel

Primary module:
- `src/components/IgnitePanel.tsx`

Responsibilities:
- poll `/api/fleet/status` every 5 seconds to infer the visible state of `KAREN_AI`
- trigger `/api/fleet/resuscitate`
- trigger `/api/ypp/generate`
- render predicted APV
- activate local `goldenIgnition` visuals when APV is high
- show backend preview content when present
- consume `useTelemetry(100)` for live logs
- subscribe to global `neural-engine-error` events

Important ownership boundary:
- `goldenIgnition` is local presentation state, not a persisted backend lifecycle state
- temporary `REBOOTING` is a UI approximation that is later reconciled by `/api/fleet/status`

Fallback boundary:
- if `VITE_ENABLE_UI_FALLBACKS === 'true'`, the panel can inject a simulated success response when `/api/ypp/generate` fails
- that path is useful for UI continuity, but it is controlled-mode behavior, not production proof

### 3.3 FleetDashboard

Primary module:
- `src/components/FleetDashboard.tsx`

Responsibilities:
- poll `/api/fleet/status` every 5 seconds
- derive `primaryNode` from `KAREN_AI` or the first available channel
- poll `/api/fleet/retention/:channelId` every 10 seconds
- poll `/api/fleet/genome-ranking/:channelId` every 15 seconds
- poll `/api/fleet/failure-immunity/:channelId` every 15 seconds
- poll `/api/fleet/pruned-genomes` every 20 seconds
- submit `/api/fleet/add` for node creation
- react to telemetry by:
  - flashing `viralHits` for 5 seconds
  - refreshing the fleet snapshot on synchronization-style events

Primary source of truth for the page:
- `channels` from `/api/fleet/status`

Secondary derived datasets:
- retention snapshots
- ranked genes
- pruned genomes
- failure immunity view

### 3.4 LineageTree

Primary module:
- `src/components/LineageTree.tsx`

Responsibilities:
- derive roots from channels without `parentId`
- recursively render children from `parentId`
- render transient viral highlighting from `viralHits`
- derive combat highlighting from `lastUploadTime`
- render dead-state styling from `channel.status`

Non-responsibilities:
- no fetching
- no mutation
- no authority over hierarchy data

This is a pure derived visualization layer.

### 3.5 PublishPlan

Primary module:
- `src/components/PublishPlan.tsx`

Responsibilities:
- poll `/api/ypp/plan` every 10 seconds
- render queue rows returned from manifests-backed backend state
- show:
  - main lifecycle status
  - YouTube upload/publish status
  - comment status
  - pinned comment status
  - ghost comment status
- surface upload/comment failures when present

Important ownership boundary:
- `PublishPlan` observes persisted manifest state
- it does not initiate generation or create manifests itself

Fallback boundary:
- if `VITE_ENABLE_UI_FALLBACKS === 'true'`, it may inject mock queue rows on read failure
- that branch is controlled-mode support only

## 4. End-to-End Workflows

### 4.1 Boot and View Switching

```mermaid
sequenceDiagram
    participant Browser as Browser
    participant Main as main.tsx
    participant App as App.tsx
    participant View as Active View

    Browser->>Main: load app
    Main->>App: mount root tree
    App->>App: initialize view='ignite'
    App-->>View: render IgnitePanel
    Browser->>App: click nav button
    App->>App: setView('ignite' | 'fleet' | 'plan')
    App-->>View: swap root panel
```

Current-state interpretation:
- boot is simple and finite
- root navigation has exactly one authority: `App.tsx`

### 4.2 Plan Generation and Queue Handoff

```mermaid
sequenceDiagram
    participant User as Operator
    participant Ignite as IgnitePanel
    participant API as ApiService
    participant Server as server/index.ts
    participant DB as manifests
    participant Ralph as RalphLoopOrchestrator
    participant Plan as PublishPlan

    User->>Ignite: click Generate
    Ignite->>API: POST /api/ypp/generate
    API->>Server: request generation
    Server->>DB: insert manifest row
    Server-->>Ignite: predicted_apv + plan_id + content
    Ralph->>DB: advance manifest lifecycle
    Plan->>API: GET /api/ypp/plan
    API->>Server: read queue
    Server-->>Plan: persisted rows
```

Current-state interpretation:
- `IgnitePanel` is the command surface
- `/api/ypp/generate` is the queue-entry contract
- the real handoff from generate to queue is persistence in `manifests`
- `predicted_apv` drives local UI presentation, not queue authority

Fallback boundary:
- server-side generation may still produce E2E fallback content in some validation modes
- UI-side generation may still simulate success if the fallback flag is enabled
- those branches must not be misrepresented as strict-real proof

### 4.3 Core Node Resuscitation

```mermaid
sequenceDiagram
    participant User as Operator
    participant Ignite as IgnitePanel
    participant API as ApiService
    participant Server as /api/fleet/resuscitate
    participant Status as /api/fleet/status

    User->>Ignite: click Resuscitate
    Ignite->>Ignite: setCoreStatus('REBOOTING')
    Ignite->>API: POST /api/fleet/resuscitate
    API->>Server: recovery request
    Server-->>Ignite: success/failure
    Ignite->>API: polling loop continues
    API->>Status: GET /api/fleet/status
```

Current-state interpretation:
- the user sees a temporary local recovery state immediately
- visible truth eventually converges back through `/api/fleet/status`

### 4.4 Fleet Monitoring and Analytics Refresh

```mermaid
sequenceDiagram
    participant Fleet as FleetDashboard
    participant API as ApiService
    participant Server as server/index.ts
    participant DB as persistence
    participant Tree as LineageTree

    loop every 5 seconds
        Fleet->>API: GET /api/fleet/status
        API->>Server: read channels
        Server-->>Fleet: channels[]
    end

    loop every 10 to 20 seconds
        Fleet->>API: GET retention/genome/immunity/pruned endpoints
        API->>Server: query analytics views
        Server->>DB: read persisted evidence
        Server-->>Fleet: derived datasets
    end

    Fleet-->>Tree: channels + viralHits
```

Current-state interpretation:
- `channels` is the canonical page state
- analytics panels are derivative views over persistence-backed services
- telemetry augments refresh behavior but does not replace periodic polling

### 4.5 Add Node Synchronization

```mermaid
sequenceDiagram
    participant User as Operator
    participant Fleet as FleetDashboard
    participant API as ApiService
    participant Server as /api/fleet/add
    participant WS as telemetry

    User->>Fleet: submit URL + niche
    Fleet->>API: POST /api/fleet/add
    API->>Server: add-node request
    Server-->>Fleet: success
    WS-->>Fleet: synchronization log
    Fleet->>API: GET /api/fleet/status
```

Current-state interpretation:
- the frontend does not optimistically append a node
- backend confirmation plus telemetry-triggered refresh completes the visible sync path

### 4.6 Publish Queue Observation

```mermaid
sequenceDiagram
    participant Plan as PublishPlan
    participant API as ApiService
    participant Server as /api/ypp/plan
    participant DB as manifests

    Plan->>API: GET /api/ypp/plan
    API->>Server: queue request
    Server->>DB: read manifests
    Server-->>Plan: mapped queue rows
    loop every 10 seconds
        Plan->>API: refresh
    end
```

Current-state interpretation:
- `PublishPlan` is a long-running state observer
- queue row authority comes from manifest-backed fields returned by the backend

## 5. Backend Contract Map

### 5.1 GUI-Visible Endpoint Matrix

| Endpoint | Method | Primary caller | Request shape | Response shape | Workflow role | Authority behind route |
| --- | --- | --- | --- | --- | --- | --- |
| `/api/fleet/status` | `GET` | `IgnitePanel`, `FleetDashboard` | none | `{ status, data: ChannelStatus[] }` | fleet snapshot | `FleetManager` data exposed through `server/index.ts` |
| `/api/fleet/resuscitate` | `POST` | `IgnitePanel` | `{ channelId }` | `{ status, message, tier }` | manual recovery | wallet + fleet recovery services |
| `/api/fleet/add` | `POST` | `FleetDashboard` | `{ url, niche }` | `{ status, data }` | node creation | fleet persistence, wallet init, profile bootstrap |
| `/api/fleet/retention/:channelId` | `GET` | `FleetDashboard` | path param | `{ status, data: RetentionSnapshot[] }` | retention view | `retention_snapshots` table |
| `/api/fleet/genome-ranking/:channelId` | `GET` | `FleetDashboard` | path param | `{ status, data: RankedGene[] }` | ranking view | trend context + selector + fitness services |
| `/api/fleet/pruned-genomes` | `GET` | `FleetDashboard` | none | `{ status, data: PrunedGene[] }` | pruning audit | `gene_fitness` joined with `viral_genes` |
| `/api/fleet/failure-immunity/:channelId` | `GET` | `FleetDashboard` | path param | `{ status, data: FailureImmunityView }` | mutation comparison | failure summary + retention genome services |
| `/api/ypp/generate` | `POST` | `IgnitePanel` | generation payload and optional mode flags | `{ status, data: { predicted_apv, plan_id, action, content } }` | create plan and anchor manifest | generation path plus manifest insert in `server/index.ts` |
| `/api/ypp/plan` | `GET` | `PublishPlan` | none | `{ status, data: PlannedVideo[] }` | queue observation | `manifests` table |
| `/api/ws/logs` | `WS` | `useTelemetry` | websocket connect | log events | live observability | `SysLogService` WebSocket broadcast |

### 5.2 Source-of-Truth Rules

| Concern | Current source of truth |
| --- | --- |
| active top-level page | `App.tsx:view` |
| visible core node state | `/api/fleet/status` response, with temporary local UI approximation during resuscitation |
| fleet hierarchy | `channels.parentId` |
| queue lifecycle | `manifests.status` exposed via `/api/ypp/plan` |
| upload state | `manifests.youtubeStatus` |
| comment progression | `manifests.commentStatus`, `pinnedCommentStatus`, `ghostCommentStatus` |
| post-publish learning state | `manifests.learningStatus` plus downstream persistence updates |
| retention evidence | `retention_snapshots` |
| gene fitness/pruning view | `gene_fitness` and selector-derived reads |
| viral memory view | `viral_genes` |
| operator observability | `/api/ws/logs` |

### 5.3 Ownership Observations

Clear ownership:
- navigation: `App.tsx`
- REST transport: `ApiService`
- telemetry transport: `useTelemetry`
- queue rendering: `PublishPlan`
- manifest lifecycle progression visible to the GUI: `RalphLoopOrchestrator`
- post-publish observation: `ManifestLearningService`

Residual overlap risk:
- `autonomousOrchestrator.ts` still exists as a broader automation actor, so architectural language should avoid implying that every workflow is owned by one monolithic orchestrator
- the queue path is more unified than before, but the broader platform still contains multiple automation lanes

## 6. Source-of-Truth and Boundary Analysis

### 6.1 Architectural Strengths

The GUI has a strong separation between:
- app-shell navigation
- page-level workflow ownership
- shared client infrastructure
- backend persistence and orchestration

This makes the current system easier to reason about than a more tightly coupled single-panel design.

### 6.2 Important Boundaries

Boundary 1: local UI state vs persisted runtime state
- example: `goldenIgnition` is not a backend lifecycle event
- example: `REBOOTING` in Ignite is an interim UI status before fleet polling confirms the real state

Boundary 2: canonical data vs derivative visualization
- `channels` is authoritative for FleetDashboard
- `LineageTree` is derived from `channels`
- analytics panels are derivative reads over persistence-backed services

Boundary 3: queue creation vs queue observation
- `IgnitePanel` creates work
- `PublishPlan` observes work
- `manifests` persistence is the handoff boundary

Boundary 4: proof vs inference
- source inspection proves ownership and control-flow shape
- runtime artifacts are needed before claiming that a workflow is materially closed

## 7. Fallbacks, Gaps, and Operational Risks

### 7.1 Known Fallback Paths

Observed fallback or controlled-mode branches include:
- UI fallback in `IgnitePanel.tsx` when `VITE_ENABLE_UI_FALLBACKS === 'true'`
- UI mock queue in `PublishPlan.tsx` when `VITE_ENABLE_UI_FALLBACKS === 'true'`
- server-side E2E fallback generation in `/api/ypp/generate` when fallback flags allow it
- non-real or ghost-capable upload/publish paths used by some validation runs

Impact:
- these branches are useful for deterministic testing and UI continuity
- they reduce the credibility of any claim that tries to describe the whole system as already strict-real or production-hardened

### 7.2 Current Gaps

The main remaining gaps are:
- strict-real end-to-end proof is still missing
- external platform reliability remains a hard constraint
- some recent failure artifacts show that upload-stage hardening is not complete
- broader orchestration language still needs care to avoid overstating convergence across all automation lanes

### 7.3 Recent Failure Evidence

A recent failure artifact, `.runtime/e2e-full/fail_1775120729621.log`, shows a plan failing with:

`lastUploadError: "Circuit Breaker is OPEN for MatrixUploader"`

That proves the pipeline is not yet uniformly hardened, even though earlier successful runs demonstrate substantial closure of the main workflow.

## 8. Validation Evidence and Engineering Verdict

### 8.1 Controlled-Mode Evidence

Artifact:
- `.runtime/e2e-full/report_1774922379541.json`

Observed result:
- `success: true`
- `realMode: false`
- lifecycle history ended at `PUBLISHED|YT:PUBLISHED|C:POSTED|PUB:Y`

Observed transitions:
- `GENERATING`
- `PROCESSING`
- `UPLOADING`
- `PUBLISHED`

What this proves:
- a generated plan can become a manifest-backed queue item
- the queue can advance to published state
- comment status can reach `POSTED`

What it does not prove:
- strict-real external platform closure
- absence of fallback dependence

### 8.2 Additional Controlled-Mode Regression Evidence

Artifact:
- `.runtime/e2e-full/report_1774923537258.json`

Observed result:
- `success: true`
- `realMode: false`
- transitions included:
  - `GENERATING`
  - `GENERATED`
  - `SCHEDULED`
  - `PUBLISHED`

Why it matters:
- it shows the queue can traverse a scheduled path before publication
- it confirms that the manifests-backed queue view is not limited to one direct publish happy path

### 8.3 Degraded-Real Evidence

Artifact:
- `.runtime/e2e-full/report_1774928052728.json`
- `.runtime/e2e-full/report_1774926937240.json`

Observed successful degraded-real run:
- `.runtime/e2e-full/report_1774928052728.json`
- `success: true`
- `realMode: true`
- `realModeDegraded: true`
- lifecycle included:
  - `GENERATING`
  - `PROCESSING`
  - `UPLOADING`
  - `SCHEDULED`
  - `PUBLISHED`
- final visible queue state included:
  - `youtubeStatus: PUBLISHED`
  - `commentStatus: POSTED`

Observed mixed degraded-real evidence:
- `.runtime/e2e-full/report_1774926937240.json` is also `success: true` with `realMode: true` and `realModeDegraded: true`
- that run still reached `PUBLISHED`
- but its final row ended with `commentStatus: FAILED`

What this proves:
- degraded-real mode can reach a published manifest and a published YouTube state
- degraded-real mode sometimes reaches full comment completion, but not consistently
- the queue lifecycle is stronger than the comment-completion guarantee under degraded-real conditions

What it does not prove:
- consistent comment completion in degraded-real mode
- strict-real behavior without degraded allowances

### 8.4 Strict-Real Status

Strict-real proof is still insufficient.

Current honest status:
- the architecture is strongly implementation-observed
- the main workflow is artifact-proven in controlled mode
- the main workflow is artifact-proven in degraded-real mode
- the system is not yet artifact-proven in strict-real mode

Most specific currently documented blocker:
- `server/services/askStudioAgent.ts` explicitly treats a YouTube Studio login wall as a strict-real error path
- the local verification utility in `scripts/verify_askstudio_auth.ts` checks whether the AskStudio profile is redirected to `accounts.google.com`
- in other words, the current strict-real generation boundary is blocked when the AskStudio browser profile is unauthorized for YouTube Studio

Practical consequence:
- controlled and degraded-real paths may continue via fallback or degraded allowances
- strict-real generation cannot be claimed closed until the AskStudio profile reaches YouTube Studio without hitting the login wall

### 8.5 Engineering Verdict

Best current verdict:

- the GUI is structurally real, not fake-wired
- the main generate-to-queue-to-publish workflow is substantially closed
- the telemetry loop is real and operational
- the FleetDashboard analytics surface is backed by real persistence reads
- degraded-real evidence is materially positive but still mixed at the comment-completion boundary
- the overall system still carries fallback and external-platform hardening limits
- the project should not yet be described as fully production-hardened in strict-real conditions

## 9. Recommended Next Actions

1. Tighten the final document evidence links.
   - Add direct artifact references wherever the analysis claims a workflow is materially closed.

2. Keep controlled-mode and degraded-real claims separate.
   - Do not merge their evidence into a single "real-mode success" statement.

3. Run or capture a clean strict-real validation artifact.
   - The current document can only claim strict-real remains unproven.

4. Continue hardening upload-path reliability.
   - Recent failure evidence shows `MatrixUploader` can still block publication.

5. Revisit orchestration wording whenever backend ownership changes.
   - The documentation should continue to favor precise ownership over simplified "single brain" narratives.

## Evidence Base

This analysis is grounded in:
- `src/main.tsx`
- `src/App.tsx`
- `src/components/IgnitePanel.tsx`
- `src/components/FleetDashboard.tsx`
- `src/components/LineageTree.tsx`
- `src/components/PublishPlan.tsx`
- `src/hooks/useTelemetry.ts`
- `src/services/apiService.ts`
- `server/index.ts`
- `server/services/ManifestLearningService.ts`
- `.runtime/e2e-full/report_1774922379541.json`
- `.runtime/e2e-full/report_1774923537258.json`
- `.runtime/e2e-full/report_1774928052728.json`
- `.runtime/e2e-full/fail_1775120729621.log`

## 10. Strict-Real E2E Readiness Assessment

### 10.0 Current Workspace Delta

This section was originally written against an earlier workspace snapshot. As of the current repository state, several readiness items have moved forward:

- `App.tsx` now exposes stable shell and navigation anchors: `app-shell`, `global-nav`, `nav-ignite`, `nav-fleet`, `nav-plan`, and `app-suspense-fallback`.
- `FleetDashboard.tsx` now exposes stable anchors for the root view, add-node controls, lineage tree, telemetry connection, and analytics panels.
- `IgnitePanel.tsx` now exposes stable root, generate, APV, plan ID, error, and preview anchors.
- `PublishPlan.tsx` now exposes stable root, queue, loading, error, empty, row, status-cell, and status-badge anchors.
- `playwright.config.ts` now exists and targets `tests/e2e`.
- `tests/e2e/frontend.spec.ts` now provides Playwright smoke coverage for shell loading, navigation, health, and `/api/fleet/status`.
- `scripts/e2e_full_pipeline.ts` now defaults `E2E_FORCE_PLAN_FALLBACK` to `false` and contains strict-real environment seal checks for fallback-capable flags.
- `scripts/verify_strict_real_profiles.ts` now provides a unified AskStudio plus KAREN_AI authorization preflight and writes structured artifacts under `.runtime/strict-real-preflight`.
- `.runtime/strict-real-preflight/strict_real_profiles_2026-04-24T11-37-36-692Z.json` reports `strictReady: true` for both AskStudio and KAREN_AI upload profiles.

Remaining current gaps:

- strict-real closed-loop proof still needs an artifact that ties the current authorization preflight into the publish pipeline and proves no fallback contamination.
- `MatrixUploader` remains the highest-risk runtime bridge because it owns the YouTube Studio upload path and has recent circuit-breaker failure evidence.

The project is not yet ready to claim strict-real browser end-to-end closure.

This does not mean the GUI is fake-wired or the backend path is missing. The narrower and more accurate conclusion is:

- the GUI is real
- the backend contracts are real
- the manifests-backed queue is real
- controlled-mode and degraded-real evidence are materially positive
- strict-real proof is still blocked by readiness gaps in configuration, authorization, GUI testability, anti-fallback assertions, and formal E2E harness structure

### 10.1 Current Readiness Verdict

Current honest readiness status:

- not ready for credible strict-real GUI E2E proof
- ready for a focused strict-real hardening phase
- already capable of partial real-path validation, but not yet capable of excluding degraded or fallback branches with sufficient confidence

### 10.2 Blocking Categories

The remaining blockers fall into five categories.

#### A. Strict-Real Runtime Configuration Is Not Sealed

Strict-real proof requires degraded branches to be excluded by configuration, not merely avoided by convention.

Observed blockers include:

- `.env` still enables `E2E_ALLOW_SYNTHETIC_VIDEO=true`
- `.env` still enables `E2E_ALLOW_GHOST_UPLOAD=true`
- `.runtime/e2e-full/run_e2e_full.ps1` still contains `E2E_FORCE_PLAN_FALLBACK="true"`
- `scripts/e2e_full_pipeline.ts` still defaults `E2E_FORCE_PLAN_FALLBACK` to a fallback-tolerant posture unless explicitly overridden

Practical implication:

- a passing run could still be contaminated by fallback-capable execution unless explicit proof is added

#### B. Authorization Proof Is Incomplete

Strict-real closure depends on at least two browser-profile authorities:

- AskStudio generation authority
- KAREN_AI upload/comment authority

These are not the same profile path.

Observed blockers include:

- `scripts/verify_askstudio_auth.ts` validates `.playwright-userData/askstudio`
- `scripts/verify_auth.ts` validates `.playwright-fleet/profile_KAREN_AI`
- `auth_output.txt` shows a key upload profile redirected to `accounts.google.com` and marked unauthorized
- current verification evidence is not yet unified into one structured preflight result

Practical implication:

- “authorized” cannot yet be claimed for the whole strict-real path

#### C. GUI Testability Is Incomplete

The frontend does not yet expose enough stable semantic hooks for robust browser automation.

Observed state:

- `IgnitePanel.tsx` already exposes partial `data-testid` coverage
- `App.tsx` still lacks stable nav-level automation anchors
- `FleetDashboard.tsx` still lacks stable test IDs for node creation, analytics panels, and telemetry surfaces
- `PublishPlan.tsx` still lacks stable queue-row and status-cell anchors
- some current browser automation still relies on text matching or weak positional selectors

Practical implication:

- browser verification remains more brittle than it should be for a proof-grade E2E suite

#### D. Anti-Fallback Assertions Are Not Yet Sufficient

Current scripts can detect some failure states, but they do not yet fully prove that strict-real execution avoided fallback contamination.

Observed gaps include:

- `scripts/e2e_full_pipeline.ts` rejects `GHOST_` URLs in strict mode
- the same script does not yet explicitly reject local fallback asset paths
- it does not yet explicitly reject fallback titles such as AskStudio fallback phrasing
- it does not yet explicitly reject synthetic video evidence or fallback/error markers in final persisted fields
- it does not yet prove the absence of login-wall evidence in the final artifact set

Practical implication:

- a run may still be green without being proof-grade strict-real

#### E. Formal E2E Harness Structure Is Not Yet Established

The repository contains useful validation scripts, but not yet a unified formal E2E harness.

Observed state:

- useful standalone scripts exist in `scripts/`
- there is no formal `playwright.config.ts`
- there is no formal `tests/e2e/` suite structure
- there is no single standardized strict-real test entrypoint with unified artifacts and reports

Practical implication:

- validation is still script-centric rather than framework-grade and repeatable

### 10.3 Minimum Conditions Before Real Browser Closed-Loop Validation

Before initiating strict-real browser closed-loop automation, the following conditions should be met.

1. Seal strict-real runtime flags.
   - disable synthetic video fallback
   - disable ghost upload fallback
   - disable forced plan fallback
   - keep degraded-real disabled during strict-real proof runs

2. Establish dual-profile authorization preflight.
   - verify AskStudio profile reaches YouTube Studio without login redirect
   - verify KAREN_AI upload profile reaches YouTube Studio without login redirect
   - archive screenshots, URLs, and structured pass/fail results

3. Complete GUI automation anchors.
   - add stable `data-testid` coverage to `App.tsx`
   - add stable `data-testid` coverage to `FleetDashboard.tsx`
   - add stable `data-testid` coverage to `PublishPlan.tsx`

4. Upgrade strict-real anti-fallback assertions.
   - reject ghost URLs
   - reject local fallback video paths
   - reject fallback titles and fallback error patterns
   - reject synthetic and login-wall evidence in final reports

5. Formalize the E2E harness.
   - add `playwright.config.ts`
   - add `tests/e2e/`
   - separate preflight, GUI smoke, and strict-real proof suites

### 10.4 Recommended Implementation Work Packages

The remaining work is concrete enough to organize into four implementation packages.

#### Package A: Strict-Real Configuration Sealing

Goal:

- make strict-real execution reject degraded branches by configuration, not by hope

Required work:

- introduce a strict-real environment profile
- disable synthetic video fallback in strict-real runs
- disable ghost upload fallback in strict-real runs
- disable forced plan fallback in strict-real runs
- ensure degraded-real flags are off during strict-real proof runs

Expected result:

- a strict-real run starts from a configuration state that is already hostile to fallback contamination

#### Package B: Dual-Profile Authorization Proof

Goal:

- prove that both real browser authorities are authorized before strict-real execution begins

Required work:

- unify AskStudio authorization verification and KAREN_AI upload-profile verification into one preflight workflow
- emit structured evidence containing:
  - profile path
  - current URL
  - authorization verdict
  - screenshot path
  - timestamp
- fail preflight if either profile is unauthorized

Expected result:

- the project can make a precise, evidence-backed claim about strict-real browser readiness at the authorization boundary

#### Package C: GUI Testability Hardening

Goal:

- give the browser suite a stable semantic automation surface

Required work:

- add stable `data-testid` coverage to:
  - global navigation
  - root views
  - Fleet add-node controls
  - PublishPlan queue rows and status cells
  - telemetry connection indicators
  - key error banners and failure surfaces
- prefer semantic selectors and stable test IDs over positional or weak text-based selectors
- remove reliance on last-button or fragile fallback selectors in GUI automation scripts

Expected result:

- GUI automation becomes stable enough to support proof-grade runs and future regression coverage

#### Package D: Strict-Real Proof Harness Hardening

Goal:

- convert existing scripts into a proof-capable strict-real validation harness

Required work:

- formalize Playwright configuration and E2E suite layout
- keep GUI smoke verification separate from strict-real proof verification
- upgrade strict-real pipeline assertions to reject:
  - ghost URLs
  - local fallback assets
  - synthetic video evidence
  - fallback titles or fallback error payloads
  - login-wall evidence in final artifacts
- classify failures into useful categories such as:
  - authorization
  - fallback contamination
  - upload failure
  - comment failure
  - infrastructure failure

Expected result:

- strict-real runs produce artifacts that support a narrow but defensible engineering claim

### 10.5 Suggested Execution Order

Recommended order:

1. Package A: Strict-Real Configuration Sealing
2. Package B: Dual-Profile Authorization Proof
3. Package C: GUI Testability Hardening
4. Package D: Strict-Real Proof Harness Hardening

Reasoning:

- configuration must be sealed before proof is meaningful
- authorization must be proven before real browser execution is credible
- testability hooks should exist before investing further in automation stability
- strict-real proof logic should be hardened only after those earlier conditions are satisfied

### 10.6 Readiness Threshold For Launching Strict-Real Browser Validation

A strict-real browser validation run should begin only after all of the following are true:

- strict-real env flags exclude degraded execution
- AskStudio profile is authorized
- KAREN_AI upload profile is authorized
- root views and queue surfaces expose stable test IDs
- strict-real pipeline assertions reject fallback and ghost contamination
- a formal Playwright harness exists for repeatable execution and artifact capture

If those conditions are not met, the project can still run useful exploratory validation, but it should not describe the result as strict-real proof.

### 10.7 Final Engineering Position

Most accurate current engineering position:

- the system is close enough that the remaining strict-real work is implementation-bounded, not conceptually blocked
- the project does not need a new architecture to reach credible strict-real proof
- it does need a disciplined hardening pass focused on proof quality, not just feature behavior

The main problem is no longer “can the system do the work?”
The main problem is “can the system prove it did the work without degraded assistance?”

## Appendix A. Suggested Files And Script Additions

Current implementation status:

- `playwright.config.ts` already exists.
- `tests/e2e/frontend.spec.ts` already exists.
- `scripts/verify_strict_real_profiles.ts` already exists.
- `src/App.tsx` already has stable navigation anchors.
- `src/components/FleetDashboard.tsx` already has stable add-node, telemetry, lineage, and analytics anchors.

Suggested additions for the hardening phase:

- `tests/e2e/preflight/strict-real-preflight.spec.ts`
- `tests/e2e/gui/navigation.spec.ts`
- `tests/e2e/gui/fleet.spec.ts`
- `tests/e2e/gui/publish-plan.spec.ts`
- `tests/e2e/strict-real/closed-loop.spec.ts`
- `tests/e2e/helpers/selectors.ts`
- `tests/e2e/helpers/assertions.ts`
- `config/env.strict-real.example`

Suggested file-level upgrades:

- `src/App.tsx`
  - keep existing stable nav and fallback test IDs covered by tests
- `src/components/IgnitePanel.tsx`
  - complete the command, telemetry, APV, and preview test surface
- `src/components/FleetDashboard.tsx`
  - keep existing stable test IDs for node creation and analytics panels covered by tests
- `src/components/PublishPlan.tsx`
  - add stable queue-row and status-cell test IDs
  - fail fast in strict-real mode rather than rendering UI fallback rows
- `scripts/e2e_full_pipeline.ts`
  - add anti-fallback and anti-ghost assertions beyond URL shape alone
- `scripts/e2e_web_workflows.ts`
  - migrate from weak selectors to semantic hooks and test IDs

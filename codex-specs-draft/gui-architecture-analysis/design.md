# Design Document

## Overview

This design defines the target structure for a maintainable, evidence-based analysis of the MCN Fleet GUI architecture. Unlike the previous draft, this document is centered on the real runtime system in the repository rather than on a meta-workflow for producing documentation.

The analysis produced from this design must answer five practical questions for engineers:

1. What are the real top-level GUI surfaces and which module owns each one?
2. How do user actions move through React state, REST endpoints, WebSocket telemetry, and persistence-backed backend services?
3. Where is authority held today for navigation, queue state, fleet state, lineage state, and post-publish learning state?
4. Which behaviors are proven by implementation and validation artifacts, and which are still fallback-bound or partially inferred?
5. What concrete engineering actions remain to close proof gaps or architectural overlaps?

This design keeps the good parts of the prior draft:
- strict separation between current-state description and recommendations
- evidence-first claims
- explicit mode boundaries for controlled, degraded-real, and strict-real validation

But it replaces synthetic pseudo-components with actual repository modules and actual workflow ownership.

## Architecture

### Runtime Architecture Diagram

```mermaid
graph TB
    Main[main.tsx]
    App[App.tsx<br/>view controller]

    Ignite[IgnitePanel.tsx<br/>command surface]
    Fleet[FleetDashboard.tsx<br/>monitoring surface]
    Plan[PublishPlan.tsx<br/>mission queue surface]
    Tree[LineageTree.tsx<br/>derived visualization]

    Api[apiService.ts<br/>REST wrapper]
    Telemetry[useTelemetry.ts<br/>WebSocket hook]

    Server[server/index.ts<br/>Express + WS gateway]
    Ralph[RalphLoopOrchestrator.ts]
    Auto[autonomousOrchestrator.ts]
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
    Server --> Auto
    Ralph --> Learning
    Ralph --> DB
    Auto --> DB
    Learning --> DB
```

### Ownership Model

The architecture analysis must describe the GUI as four layers with explicit authority:

1. Entry and navigation layer
   - `src/main.tsx` mounts the React tree.
   - `src/App.tsx` owns top-level view switching through local `view` state.
   - No router exists; navigation authority is intentionally local and finite.

2. Page-level workflow layer
   - `src/components/IgnitePanel.tsx` owns plan generation, resuscitation actions, APV display, and global error banner display.
   - `src/components/FleetDashboard.tsx` owns fleet snapshot polling, derived intelligence panels, node creation requests, and telemetry-driven refresh/highlight behavior.
   - `src/components/PublishPlan.tsx` owns queue visualization for manifest lifecycle and comment/upload sub-status.

3. Shared client infrastructure layer
   - `src/services/apiService.ts` owns request-response transport and error broadcasting.
   - `src/hooks/useTelemetry.ts` owns WebSocket lifecycle, reconnect logic, and log buffering.
   - `src/components/LineageTree.tsx` is a pure derived visualization consumer and does not own data fetching.

4. Backend contract and persistence layer
   - `server/index.ts` owns the public HTTP and WebSocket contract exposed to the GUI.
   - `server/services/RalphLoopOrchestrator.ts` owns the manifest lifecycle progression visible in `PublishPlan`.
   - `server/services/autonomousOrchestrator.ts` remains relevant for broader fleet automation, but it is not the primary GUI queue owner.
   - `server/services/ManifestLearningService.ts` and database-backed services own retention and learning side effects after publication.

## Component and Interface Design

### 1. App Shell and View Ownership

Actual modules:
- `src/main.tsx`
- `src/App.tsx`

Responsibilities:
- Mount the application.
- Lazily load the three root views.
- Hold the active page in a local discriminated union: `'ignite' | 'fleet' | 'plan'`.
- Keep business state out of the app shell.

Why this matters for the analysis:
- Requirement 1 needs the document to identify the real root entry and primary views.
- Requirement 3 needs navigation ownership to be explicit.

### 2. Ignite Workflow Surface

Actual module:
- `src/components/IgnitePanel.tsx`

Responsibilities:
- Poll `/api/fleet/status` every 5 seconds to derive the visible state of `KAREN_AI`.
- Trigger `/api/fleet/resuscitate` for manual node recovery.
- Trigger `/api/ypp/generate` for plan generation.
- Render predicted APV, local golden-ignition visuals, and preview payloads.
- Subscribe to `neural-engine-error` events emitted by `ApiService`.
- Consume `useTelemetry(100)` for live logs.

Key design rule:
- The analysis must clearly distinguish local UI state such as `goldenIgnition` from backend lifecycle state such as manifest status or node status.

Fallback boundary:
- UI fallback behavior exists behind `VITE_ENABLE_UI_FALLBACKS`.
- The analysis must treat these branches as controlled-mode behavior, not as production proof.

### 3. Fleet Monitoring Surface

Actual modules:
- `src/components/FleetDashboard.tsx`
- `src/components/LineageTree.tsx`

Responsibilities in `FleetDashboard.tsx`:
- Poll `/api/fleet/status` every 5 seconds.
- Poll `/api/fleet/retention/:channelId` every 10 seconds.
- Poll `/api/fleet/genome-ranking/:channelId` every 15 seconds.
- Poll `/api/fleet/failure-immunity/:channelId` every 15 seconds.
- Poll `/api/fleet/pruned-genomes` every 20 seconds.
- Trigger `/api/fleet/add` for node creation.
- Consume telemetry to:
  - flash viral-hit state for 5 seconds
  - refresh the fleet snapshot when synchronization events appear

Responsibilities in `LineageTree.tsx`:
- Derive hierarchy from `parentId`.
- Render temporary event state from `viralHits`.
- Derive combat state from `lastUploadTime`.
- Never fetch or mutate authoritative data itself.

Key design rule:
- The analysis must label `channels` as the page's primary source of truth and `LineageTree` as a pure derived view.

### 4. Publish Queue Surface

Actual module:
- `src/components/PublishPlan.tsx`

Responsibilities:
- Poll `/api/ypp/plan` every 10 seconds.
- Render manifest-level status plus YouTube/comment sub-status.
- Expose the queue as a long-running lifecycle view rather than a one-shot result surface.
- Optionally inject mock rows only when `VITE_ENABLE_UI_FALLBACKS === 'true'`.

Key design rule:
- The analysis must separate queue lifecycle state from generation initiation.
- `PublishPlan` observes and renders persisted state; it does not create manifests itself.

### 5. Shared Client Infrastructure

Actual modules:
- `src/services/apiService.ts`
- `src/hooks/useTelemetry.ts`

Responsibilities:
- `ApiService` wraps `fetch`, parses JSON, throws on non-OK responses, and emits a browser `CustomEvent('neural-engine-error')`.
- `useTelemetry` establishes a WebSocket connection to `/api/ws/logs`, buffers logs, classifies optional media payloads, and reconnects after 3 seconds on disconnect.

Key design rule:
- The architecture analysis must describe the GUI as a dual-channel synchronization model:
  - request-response REST snapshots for authoritative reads and commands
  - WebSocket telemetry for temporal continuity and operator observability

### 6. Backend Gateway and Contract Owners

Actual modules:
- `server/index.ts`
- `server/services/databaseService.ts`
- `server/services/RalphLoopOrchestrator.ts`
- `server/services/autonomousOrchestrator.ts`
- `server/services/ManifestLearningService.ts`
- related read services such as `GenomeFitnessService`, `RetentionGenomeService`, `ViralGeneticService`, and `TrendContextService`

Responsibilities visible to the GUI:
- expose fleet, queue, retention, ranking, immunity, and generation endpoints
- anchor generated manifests into the database
- stream logs to `/api/ws/logs`
- advance manifest lifecycle through background orchestration
- write or expose post-publish learning signals later surfaced in FleetDashboard

Key design rule:
- The analysis must treat `server/index.ts` as the GUI contract boundary, but must also name the downstream authority when a route is just a facade over persistence or orchestration.

## Workflow Design

### Workflow 1: Application Boot and View Switching

```mermaid
sequenceDiagram
    participant Browser as Browser
    participant Main as main.tsx
    participant App as App.tsx
    participant View as Active View

    Browser->>Main: load app
    Main->>App: mount root tree
    App->>App: initialize view='ignite'
    App-->>View: lazy render IgnitePanel
    Browser->>App: click nav button
    App->>App: setView(...)
    App-->>View: swap to FleetDashboard or PublishPlan
```

Required analysis output:
- identify `App.tsx` as the sole top-level navigation owner
- note that page switching is state-based, not route-based

### Workflow 2: Plan Generation and Queue Anchoring

```mermaid
sequenceDiagram
    participant User as Operator
    participant Ignite as IgnitePanel
    participant API as ApiService
    participant Server as server/index.ts
    participant DB as manifests
    participant Ralph as RalphLoopOrchestrator
    participant Plan as PublishPlan

    User->>Ignite: Generate Plan
    Ignite->>API: POST /api/ypp/generate
    API->>Server: JSON request
    Server->>Server: compute prompt, trend context, APV
    Server->>DB: insert manifest row
    Server-->>Ignite: predicted_apv + plan_id + content
    Ralph->>DB: advance manifest lifecycle asynchronously
    Plan->>API: GET /api/ypp/plan
    API->>Server: request queue snapshot
    Server-->>Plan: persisted manifest states
```

Required analysis output:
- identify `IgnitePanel` as the command origin
- identify `/api/ypp/generate` as the queue-entry contract
- identify manifest persistence as the real handoff between generate and queue visualization
- explicitly flag frontend fallback plan synthesis as non-production proof

### Workflow 3: Core Node Resuscitation

```mermaid
sequenceDiagram
    participant User as Operator
    participant Ignite as IgnitePanel
    participant API as ApiService
    participant Server as /api/fleet/resuscitate
    participant Fleet as FleetManager

    User->>Ignite: Resuscitate
    Ignite->>Ignite: setCoreStatus('REBOOTING')
    Ignite->>API: POST /api/fleet/resuscitate
    API->>Server: command request
    Server->>Fleet: resuscitateChannel(channelId)
    Server-->>Ignite: success/failure
    Ignite->>Ignite: recover visible status through polling
```

Required analysis output:
- call out the split between optimistic local UI state and backend-confirmed fleet status
- name `/api/fleet/status` polling as the eventual visible authority

### Workflow 4: Fleet Monitoring and Derived Intelligence

```mermaid
sequenceDiagram
    participant Fleet as FleetDashboard
    participant API as ApiService
    participant Server as server/index.ts
    participant DB as persistence tables
    participant Tree as LineageTree

    loop every 5 seconds
        Fleet->>API: GET /api/fleet/status
        API->>Server: request channels
        Server-->>Fleet: channels[]
    end

    loop derived reads
        Fleet->>API: GET retention/genome/immunity/pruned endpoints
        API->>Server: request analytics views
        Server->>DB: query persistence
        Server-->>Fleet: derived datasets
    end

    Fleet-->>Tree: channels + viralHits
    Tree->>Tree: derive hierarchy and transient highlights
```

Required analysis output:
- list polling cadence exactly
- distinguish canonical fleet snapshot from derivative analytics panels
- identify `LineageTree` as a rendering-only consumer

### Workflow 5: Add Node Synchronization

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
    Server-->>Fleet: accepted/success
    WS-->>Fleet: New Node Synchronized log
    Fleet->>API: GET /api/fleet/status
```

Required analysis output:
- note that the frontend does not optimistically append a node
- explain that telemetry plus status refresh completes the user-visible synchronization path

### Workflow 6: Publish Queue Observation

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
        Plan->>API: refresh queue
    end
```

Required analysis output:
- identify manifest columns as the effective source of truth for queue rendering
- separate `status`, `youtubeStatus`, `commentStatus`, `pinnedCommentStatus`, and `ghostCommentStatus`

## Backend Contract Map

### GUI-Relevant Endpoint Table

| Endpoint | Method | Primary caller | Response role | Authority behind route |
| --- | --- | --- | --- | --- |
| `/api/fleet/status` | `GET` | `IgnitePanel`, `FleetDashboard` | current fleet snapshot | `FleetManager` data surfaced via `server/index.ts` |
| `/api/fleet/resuscitate` | `POST` | `IgnitePanel` | manual recovery command | wallet + fleet recovery actions |
| `/api/fleet/add` | `POST` | `FleetDashboard` | add-node command | fleet persistence plus profile/wallet bootstrapping |
| `/api/fleet/retention/:channelId` | `GET` | `FleetDashboard` | latest retention rows | `retention_snapshots` persistence |
| `/api/fleet/genome-ranking/:channelId` | `GET` | `FleetDashboard` | ranked gene candidates | genome selection services plus trend context |
| `/api/fleet/pruned-genomes` | `GET` | `FleetDashboard` | pruned genome audit view | `gene_fitness` + `viral_genes` persistence |
| `/api/fleet/failure-immunity/:channelId` | `GET` | `FleetDashboard` | mutation comparison view | failure summary + retention genome services |
| `/api/ypp/generate` | `POST` | `IgnitePanel` | create plan and return predicted APV | generation path + manifest insert |
| `/api/ypp/plan` | `GET` | `PublishPlan` | current manifest queue | `manifests` persistence |
| `/api/ws/logs` | `WS` | `useTelemetry` | live operational log stream | `SysLogService` WebSocket broadcast |

### Source-of-Truth Rules

The analysis document produced from this design should make the following ownership rules explicit:

| Concern | Current source of truth |
| --- | --- |
| active top-level page | `App.tsx:view` |
| core fleet snapshot | `/api/fleet/status` response |
| queue lifecycle | `manifests.status` exposed through `/api/ypp/plan` |
| upload status | `manifests.youtubeStatus` |
| comment progression | `manifests.commentStatus`, `pinnedCommentStatus`, `ghostCommentStatus` |
| hierarchy shape | `channels.parentId` rendered by `LineageTree` |
| latest retention evidence | `retention_snapshots` rows |
| genome ranking and pruning views | derived server reads over persistence and ranking services |
| live operator observability | `/api/ws/logs` stream |

## Evidence and Validation Model

### Evidence Types

The analysis should bind claims to one or more of these evidence classes:

```ts
interface EvidenceRef {
  kind: 'source-file' | 'endpoint' | 'database-contract' | 'runtime-artifact' | 'existing-analysis';
  path: string;
  lines?: string;
  claim: string;
  proofLevel: 'implementation-observed' | 'artifact-proven' | 'controlled-mode-only' | 'degraded-real' | 'strict-real' | 'inferred';
}
```

### Validation Rules

1. Static code inspection can prove ownership and control flow shape, but not full runtime closure.
2. Runtime artifacts are required before calling a workflow "closed" or "substantially closed".
3. Any flow involving UI fallback flags, server-side E2E fallback generation, or mock queue rows must be labeled `controlled-mode-only` unless stricter artifacts exist.
4. Degraded-real artifacts may support claims about real integrations attempted under known external instability, but they must not be generalized into strict-real proof.
5. Missing artifacts should downgrade the claim, not be silently ignored.

### Required Validation Sections in the Final Analysis

The final architecture analysis generated from this design must contain:
- implementation-observed architecture facts
- runtime-validated workflow claims
- explicit fallback inventory
- exact blocker list for strict-real validation
- next highest-value proof work

## Error Handling and Documentation Failure Modes

The design must treat documentation quality failures as first-class defects.

Failure handling rules:
- Missing file evidence: downgrade the claim to inferred or remove it.
- Mismatch between prose and implementation terminology: use the codebase term and rewrite the prose.
- Mixed current-state and target-state guidance: split the section into "Current State" and "Recommended Direction".
- Hidden fallback path: explicitly label the affected workflow with its mode boundary.
- Unclear authority: prefer persistence or backend owner over UI approximation, then record overlap as a risk rather than smoothing it over.

## Output Structure for the Final Architecture Analysis

The document built from this design should use this stable section layout:

1. Introduction and scope
2. Runtime architecture overview
3. Frontend ownership map
4. End-to-end workflows
5. Backend contract map
6. Source-of-truth and boundary analysis
7. Fallbacks, gaps, and operational risks
8. Validation evidence and engineering verdict
9. Recommended next actions

This structure is stable enough to support Requirement 6 while still mapping cleanly onto the actual codebase.

## Testing Strategy

This design is acceptable only if the resulting analysis passes these checks:

1. Coverage check
   - Every requirement in `requirements.md` maps to at least one section above.

2. Reality check
   - Every named component or service exists in the repository.
   - No pseudo-module such as "Section Planner" or "Document Assembler" appears as if it were a runtime actor.

3. Workflow check
   - The analysis includes boot/navigation, generation, resuscitation, add-node, fleet monitoring, and publish queue workflows.

4. Contract check
   - Every GUI-visible endpoint is mapped to at least one caller and one authority owner.

5. Boundary check
   - Controlled-mode, degraded-real, and strict-real evidence are not merged.

6. Maintainability check
   - A future change to one panel or one endpoint can update a single section without rewriting the entire document.

## Research Findings Used

This design is based on the current local repository state in:
- `G:\MCN Fleet\codex-specs-draft\gui-architecture-analysis\requirements.md`
- `G:\MCN Fleet\docs\gui_architecture_analysis.md`
- `G:\MCN Fleet\src\App.tsx`
- `G:\MCN Fleet\src\components\IgnitePanel.tsx`
- `G:\MCN Fleet\src\components\FleetDashboard.tsx`
- `G:\MCN Fleet\src\components\LineageTree.tsx`
- `G:\MCN Fleet\src\components\PublishPlan.tsx`
- `G:\MCN Fleet\src\hooks\useTelemetry.ts`
- `G:\MCN Fleet\src\services\apiService.ts`
- `G:\MCN Fleet\server\index.ts`
- `G:\MCN Fleet\server\services\databaseService.ts`
- `G:\MCN Fleet\server\services\ManifestLearningService.ts`
- `G:\MCN Fleet\server\services\RalphLoopOrchestrator.ts`
- `G:\MCN Fleet\server\services\autonomousOrchestrator.ts`

This design is now ready to move to `tasks.md`, because it is grounded in the actual GUI runtime architecture rather than in a meta-documentation workflow.

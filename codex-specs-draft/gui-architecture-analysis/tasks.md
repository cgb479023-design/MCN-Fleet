# Implementation Plan

## Overview

This task plan turns the approved requirements and current design into a concrete work sequence for producing the final MCN Fleet GUI architecture analysis. The goal is not to change the runtime system in this phase. The goal is to produce a trustworthy analysis document that is:

- aligned with the real repository structure
- explicit about ownership and workflow boundaries
- grounded in source evidence and runtime artifacts
- honest about controlled-mode, degraded-real, and strict-real proof limits

## Task List

### Phase 1: Establish the Document Backbone

- [x] 1. Create the final analysis section skeleton in `docs/gui_architecture_analysis.md`
  - Add or normalize these top-level sections:
    - Introduction and scope
    - Runtime architecture overview
    - Frontend ownership map
    - End-to-end workflows
    - Backend contract map
    - Source-of-truth and boundary analysis
    - Fallbacks, gaps, and operational risks
    - Validation evidence and engineering verdict
    - Recommended next actions
  - Remove or rewrite any leftover meta-documentation language so every section describes the real GUI runtime architecture.
  - Purpose: satisfy Requirement 1 and Requirement 6 with a stable, maintainable structure.

- [x] 2. Replace pseudo-components with real repository modules
  - Remove documentation terms that imply non-existent runtime actors such as section planners or document assemblers.
  - Re-anchor the narrative around:
    - `src/main.tsx`
    - `src/App.tsx`
    - `src/components/IgnitePanel.tsx`
    - `src/components/FleetDashboard.tsx`
    - `src/components/PublishPlan.tsx`
    - `src/components/LineageTree.tsx`
    - `src/services/apiService.ts`
    - `src/hooks/useTelemetry.ts`
    - `server/index.ts`
    - `server/services/RalphLoopOrchestrator.ts`
    - `server/services/ManifestLearningService.ts`
  - Purpose: satisfy Requirement 1.4 and the design reality check.

### Phase 2: Write the Frontend Architecture and Ownership Analysis

- [x] 3. Document entrypoint and navigation ownership
  - Explain how `src/main.tsx` mounts the app.
  - Explain how `src/App.tsx` owns top-level navigation via local `view` state rather than a router.
  - Identify the three lazily loaded root views and the intended operator-facing role of each.
  - Purpose: satisfy Requirement 1.2 and Requirement 3.1 for navigation authority.

- [x] 4. Document page-level responsibilities for each root surface
  - For `IgnitePanel.tsx`, describe generation, resuscitation, APV display, preview rendering, telemetry log usage, and error banner behavior.
  - For `FleetDashboard.tsx`, describe fleet polling, analytics polling, node creation flow, telemetry-triggered refresh, and derived intelligence panels.
  - For `PublishPlan.tsx`, describe queue observation, manifest state rendering, and sub-status presentation.
  - For `LineageTree.tsx`, describe hierarchy derivation and transient visualization behavior, while making clear it does not fetch data.
  - Purpose: satisfy Requirement 1.3 and Requirement 3.2.

- [x] 5. Document shared client infrastructure boundaries
  - Explain `ApiService` as the shared REST wrapper and global error broadcaster.
  - Explain `useTelemetry` as the WebSocket lifecycle owner, including reconnect behavior after 3 seconds.
  - Clarify how these shared utilities are consumed by the page-level surfaces.
  - Purpose: satisfy Requirement 2.1 and Requirement 2.4.

### Phase 3: Trace End-to-End Workflows

- [x] 6. Write the boot and view-switching workflow
  - Trace browser load through `main.tsx`, `App.tsx`, default `ignite` view initialization, and subsequent nav button switches.
  - Call out that view switching is state-driven, not route-driven.
  - Purpose: provide the baseline runtime workflow for Requirement 2.

- [x] 7. Write the plan-generation workflow
  - Trace user action in `IgnitePanel.tsx` through `ApiService.post('/api/ypp/generate')`, backend request handling in `server/index.ts`, manifest insertion, predicted APV response, and queue handoff to `PublishPlan.tsx`.
  - Clearly distinguish:
    - local UI state such as `goldenIgnition`
    - persisted queue state such as `manifests.status`
    - fallback plan synthesis paths
  - Purpose: satisfy Requirement 2.2, Requirement 3.1, and Requirement 4.2.

- [x] 8. Write the core-node resuscitation workflow
  - Trace the resuscitation action from `IgnitePanel.tsx` to `/api/fleet/resuscitate`.
  - Document the temporary `REBOOTING` UI state and the later reconciliation through `/api/fleet/status`.
  - Purpose: show authoritative state transitions and temporary UI approximation.

- [x] 9. Write the fleet-monitoring and add-node workflows
  - Trace polling for:
    - `/api/fleet/status`
    - `/api/fleet/retention/:channelId`
    - `/api/fleet/genome-ranking/:channelId`
    - `/api/fleet/failure-immunity/:channelId`
    - `/api/fleet/pruned-genomes`
  - Record the exact polling cadence from the code.
  - Trace add-node from form submit to `/api/fleet/add`, then to telemetry-triggered refresh.
  - Purpose: satisfy Requirement 2.2, Requirement 2.4, and Requirement 3.2.

- [x] 10. Write the publish-queue observation workflow
  - Trace `PublishPlan.tsx` polling `/api/ypp/plan`.
  - Map the rendered statuses to manifest fields returned by `server/index.ts`.
  - Explain the role of `youtubeStatus`, `commentStatus`, `pinnedCommentStatus`, and `ghostCommentStatus`.
  - Purpose: satisfy Requirement 2.2 and Requirement 3.1.

### Phase 4: Build the Backend Contract and Source-of-Truth Map

- [x] 11. Produce the GUI-visible endpoint matrix
  - For each GUI-facing endpoint, record:
    - method
    - caller
    - request shape
    - response shape
    - workflow role
    - downstream authority owner
  - Include at minimum:
    - `/api/fleet/status`
    - `/api/fleet/resuscitate`
    - `/api/fleet/add`
    - `/api/fleet/retention/:channelId`
    - `/api/fleet/genome-ranking/:channelId`
    - `/api/fleet/pruned-genomes`
    - `/api/fleet/failure-immunity/:channelId`
    - `/api/ypp/generate`
    - `/api/ypp/plan`
    - `/api/ws/logs`
  - Purpose: satisfy Requirement 2.3.

- [x] 12. Write the source-of-truth section
  - Explicitly assign authority for:
    - active page
    - fleet snapshot
    - queue lifecycle
    - upload status
    - comment progression
    - lineage hierarchy
    - retention evidence
    - genome ranking and pruning views
    - live observability
  - Call out overlap or convergence risks where responsibility is not perfectly singular.
  - Purpose: satisfy Requirement 3.1 and Requirement 3.2.

### Phase 5: Document Validation Boundaries and Risks

- [x] 13. Inventory fallback and controlled-mode behavior
  - Identify UI fallback gates such as `VITE_ENABLE_UI_FALLBACKS`.
  - Identify server-side fallback behavior in generation or queue-supporting flows where applicable.
  - Label each fallback with the affected workflow and the impact on proof credibility.
  - Purpose: satisfy Requirement 4.1 and Requirement 4.2.

- [x] 14. Write the validation evidence section
  - Connect architecture claims to available runtime artifacts, reports, and execution status when present.
  - Record exact mode boundaries for:
    - controlled-mode evidence
    - degraded-real evidence
    - strict-real evidence or blocker
  - Avoid upgrading a claim beyond what the artifact actually proves.
  - Purpose: satisfy Requirement 5.1, Requirement 5.2, and Requirement 5.3.

- [x] 15. Write the strict-real blocker and engineering verdict section
  - Identify the exact external blocker if strict-real closure is not currently proven.
  - State what is currently proven, what remains only partially validated, and what cannot yet be claimed.
  - Purpose: satisfy Requirement 4.3, Requirement 4.4, and Requirement 5.4.

### Phase 6: Finish Maintainability and Review

- [x] 16. Add actionable next steps
  - Convert residual gaps into explicit engineering actions rather than vague observations.
  - Separate current-state findings from target-state recommendations.
  - Prioritize the next highest-value proof or convergence work.
  - Purpose: satisfy Requirement 3.4 and Requirement 6.4.

- [x] 17. Perform a final consistency pass
  - Verify every section uses terminology consistent with the codebase.
  - Verify every major claim has at least one source reference or artifact boundary.
  - Verify diagrams still match the surrounding prose.
  - Verify each section can be updated independently in future revisions.
  - Purpose: satisfy Requirement 5 and Requirement 6 as a final gate.

## Dependency Order

The critical path is:

1. Build the final section skeleton.
2. Rewrite architecture ownership around real modules.
3. Trace the major workflows.
4. Build the endpoint and source-of-truth map.
5. Add fallback, validation, and verdict sections.
6. Finish recommendations and consistency review.

## Definition of Done

This spec is complete when all of the following are true:

- `docs/gui_architecture_analysis.md` follows the section structure defined in `design.md`
- the document names only real runtime modules and services
- all major GUI workflows are traced from trigger to authority owner
- all GUI-visible endpoints are mapped to callers and backend owners
- source-of-truth rules are explicit
- fallback paths and proof boundaries are clearly labeled
- validation claims are backed by concrete artifacts or downgraded appropriately
- the document ends with specific engineering next actions

## Notes for Execution

- This plan is documentation-first, not runtime-refactor-first.
- If source inspection reveals that the current analysis document already contains a valid section, preserve and refine it instead of rewriting blindly.
- If a claim depends on `.runtime` artifacts that are missing locally, keep the claim but downgrade it to inferred or previously reported evidence rather than overstating certainty.

## Execution Status

Completed on 2026-04-02:
- `codex-specs-draft/gui-architecture-analysis/design.md` was rewritten from a meta-documentation workflow into a real runtime architecture design.
- `codex-specs-draft/gui-architecture-analysis/tasks.md` was expanded into an executable documentation plan.
- `docs/gui_architecture_analysis.md` was restructured to match the approved section model and bound to concrete source files plus `.runtime` evidence.

Artifacts explicitly used during execution:
- `.runtime/e2e-full/report_1774922379541.json`
- `.runtime/e2e-full/report_1774923537258.json`
- `.runtime/e2e-full/report_1774928052728.json`
- `.runtime/e2e-full/fail_1775120729621.log`

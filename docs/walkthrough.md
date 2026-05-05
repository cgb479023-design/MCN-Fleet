# Walkthrough: Algorithm Evolution Upgrade

This walkthrough documents the algorithm-evolution enhancement that turns MCN Fleet from a static viral generator into a trend-aware, self-optimizing content system.

## What Changed

1. TrendSensor
   A Playwright-based live trend harvester now collects YouTube trending titles and niche-adjacent search suggestions. The implementation uses more semantic Playwright access patterns to reduce brittle DOM coupling.

2. AEVEngine
   The scoring model now includes `trendAlignment`, allowing the system to reward ideas that match live topic momentum instead of relying only on historical engagement signals.

3. OpenEvolve Bridge
   `ViralEvolutionService` now consumes live trend context during crossover. Parent genes are no longer blended in isolation; they are nudged toward current search and topic demand.

4. Retention Genome
   A new `RetentionGenomeService` models short-form retention as an evolvable structure: hook window, average shot duration, cut cadence, fps ramp, pattern interrupt timing, payoff timing, keyword cluster, caption density, and loop-closure style.

5. Dominion / Orchestrator Wiring
   `AutonomousOrchestrator` now senses niche trends before prompt compilation, injects evolved strategy plus live trend context into the generation prompt, evaluates generated content with a trend-aware AEV pass before render/publish, and appends diagnostic trend metadata into `viralData` for downstream observability.

6. Retention Telemetry
   A new `RetentionTelemetryService` persists post-publish retention snapshots. It fuses public YouTube proxies such as views, likes, comments, video duration, trend alignment, and retention genome quality into a stored retention signal that can influence later evolution rounds.

7. Genome Selector
   A new `GenomeSelectorService` ranks inherited genes using retention snapshots, APV, keyword overlap, and freshness. This shifts parent selection from pure APV sorting to retention-aware auto-selection.

8. Selector Visibility
   The fleet API and dashboard now expose genome rankings so operators can inspect why a specific inherited gene was selected, rather than treating the selector as a black box.

9. Automatic Promotion and Pruning
   A new `GenomeFitnessService` records the outcome of selected genes after publish. Genes can now be promoted to `elite`, remain `active`, or be filtered as `pruned`, and that status feeds back into future ranking.

10. Pruned Genome Forensics
   The API and dashboard now expose pruned genes together with their last retention, APV, trend alignment, and prompt structure, making failure analysis part of the evolutionary loop.

11. Failure Reason Tagging
   `GenomeFitnessService` now infers lightweight failure tags such as `low_hook`, `weak_trend_match`, `poor_first3s_hold`, `low_selector_confidence`, and `weak_watch_depth`, turning pruned genes into labeled failure data rather than raw leftovers.

12. Failure Immunity Feedback
   Recent high-frequency failure tags are now summarized and injected back into `OpenEvolve` and the generation prompt as an immunity layer, so future offspring are explicitly instructed to avoid repeating known losing patterns.

13. Failure-Driven Mutation Mapping
   Failure tags now trigger deterministic genome edits. For example, `low_hook` compresses the hook window and raises intro fps, while `weak_trend_match` increases caption density and expands the keyword cluster. This turns failure memory into direct structural mutation pressure.

14. Mutation Visibility
   The fleet API and dashboard now expose both the base genome and the failure-mutated genome for the active channel, making it possible to inspect exactly how failure tags are reshaping the next generation.

## Current Closed Loop

```text
TrendSensor
  -> TrendContextService
  -> RetentionGenomeService
  -> ViralEvolutionService.proposeEvolvedStrategy()
  -> DCCPCompiler / DopamineService generation
  -> Retention curve scoring
  -> AEVEngine.calculate(trendAlignment-aware)
  -> SensoryObserver public telemetry scrape
  -> RetentionTelemetryService snapshot persistence
  -> GenomeSelectorService reweights inherited genes
  -> Dashboard exposes ranked gene candidates
  -> GenomeFitnessService promotes or prunes genes after observed outcomes
  -> Dashboard exposes pruned-gene forensics
  -> Failure tags explain why genes were pruned
  -> Failure immunity feeds those tags back into future evolution
  -> Failure tags directly mutate future retention genomes
  -> Dashboard exposes base vs mutated genome state
  -> publish / observe / viral gene extraction
```

## Verification Targets

- `TrendSensor` returns a `TrendReport` with `keywords`, `topTopics`, and `timestamp`.
- `AutonomousOrchestrator` consumes live trend context before content generation.
- `ViralEvolutionService` includes trend guidance in offspring strategy synthesis.
- `RetentionGenomeService` injects time-structure directives into `videoPrompt`.
- `AEVEngine` is exercised in the production orchestration path rather than only in standalone scripts.
- `RetentionTelemetryService` stores observed retention snapshots for post-publish selection pressure.
- `GenomeSelectorService` automatically reweights inherited genes using retention history.
- Ranked gene candidates are visible through API/UI for selector explainability.
- Gene fitness status now feeds back into ranking, enabling automatic promotion and pruning.
- Pruned genes remain inspectable for post-mortem analysis instead of silently disappearing.
- Pruned genes now carry machine-generated failure tags for rapid diagnosis.
- Recent failure tags are reinjected into the mutation loop as explicit anti-pattern constraints.
- Common failure tags now produce concrete genome mutations instead of only textual warnings.
- Operators can now inspect the exact before/after genome state produced by failure-driven mutation.
- `viralData` contains trend and AEV annotations for auditability.

## Main Files

- `src/services/TrendSensor.ts`
- `src/services/AEVEngine.ts`
- `server/services/TrendContextService.ts`
- `server/services/RetentionGenomeService.ts`
- `server/services/RetentionTelemetryService.ts`
- `server/services/GenomeSelectorService.ts`
- `server/services/GenomeFitnessService.ts`
- `server/services/viralEvolutionService.ts`
- `server/services/autonomousOrchestrator.ts`

## Operational Notes

- Trend fetches are cached for 15 minutes per niche to avoid unnecessary browser churn.
- If live trend sensing fails, the system falls back to historical viral genes instead of blocking the loop.
- Trend alignment is estimated from overlap between generated copy and harvested trend keywords, producing a bounded `0.0 -> 1.0` signal for AEV scoring.
- Retention genomes are evolved twice per loop: once as a baseline from live trends and inherited keywords, then again after content generation using predicted viral potential and observed trend alignment.
- Post-publish retention snapshots are stored in `retention_snapshots` and currently use public engagement proxies as a first-generation retention signal until direct creator analytics are integrated.
- Inherited prompt genes are no longer selected only by APV; they are now re-ranked by a blended score that includes retention snapshots, topic overlap, and freshness.
- Selected genes are now stateful assets. Strong genes are promoted into an elite pool, weak genes are automatically pruned from future ranking.

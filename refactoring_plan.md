# Refactoring Plan: `autonomousOrchestrator.ts`

## 1. Introduction

This document outlines a refactoring plan for the `AutonomousOrchestrator` class, focusing on the `neuralLoop` method. The current implementation is a large, monolithic function that is difficult to maintain, test, and understand. The goal is to improve modularity, readability, and scalability by decomposing the `neuralLoop` into smaller functions and extracting business logic into dedicated service classes.

## 2. Overall Refactoring Strategy

The refactoring will be performed in three main phases:

1.  **Decomposition**: Break down the `neuralLoop` method into smaller, single-responsibility private methods within the `AutonomousOrchestrator` class.
2.  **Extraction**: Move related logic into new, specialized service classes to better follow the Single Responsibility Principle.
3.  **Cleanup**: Address code redundancy, improve naming conventions, and ensure consistency across the codebase.

## 3. Phase 1: Decomposing `neuralLoop`

The `neuralLoop` method will be broken down into the following smaller private methods. Each new method will correspond to a distinct stage of the loop.

### 3.1. `checkChannelStatus`

*   **Description**: This function will be responsible for checking the survival tier of the channel and ensuring it has enough "gas" to proceed.
*   **Rationale**: Consolidates the initial checks at the beginning of the loop, making the preconditions for execution clear.
*   **Code to be extracted**: Lines 140-159.

### 3.2. `generateContentPrompt`

*   **Description**: This function will be responsible for generating the prompt for content creation. This includes fetching trend context, selecting genes, applying mutations, and compiling the final prompt.
*   **Rationale**: This logic is a significant and distinct part of the "THINK" phase. Encapsulating it simplifies the main loop.
*   **Code to be extracted**: Lines 160-203.

### 3.3. `decideContentStrategy`

*   **Description**: This function will decide whether to use a pending publish plan from the UI or generate new "lethal content" automatically.
*   **Rationale**: Separates the decision-making process for content sourcing.
*   **Code to be extracted**: Lines 213-250.

### 3.4. `evaluateAndEvolveContent`

*   **Description**: This function will handle the "RENDER" pre-check phase. It involves predicting viral potential, evolving the genome, scoring the retention curve, calculating the AEV score, and applying a quality gate.
*   **Rationale**: This complex set of calculations represents a "quality gate" before the expensive video rendering step. It should be its own logical unit.
*   **Code to be extracted**: Lines 252-309.

### 3.5. `renderVideo`

*   **Description**: This function will manage the video generation process using the triple-engine pipeline. It will try each engine in sequence until a video is successfully created.
*   **Rationale**: Video rendering is a critical, resource-intensive step. Isolating it makes the main loop cleaner and error handling more straightforward.
*   **Code to be extracted**: Lines 311-339.

### 3.6. `publishAndDistribute`

*   **Description**: This function will handle uploading the video, updating the manifest status, deploying the "ghost fleet", and logging progress.
*   **Rationale**: Groups all post-rendering, "IGNITE" phase activities together.
*   **Code to be extracted**: Lines 346-380.

### 3.7. `observeAndHarvest`

*   **Description**: This function will perform the "SENSORY" and "HARVEST" phases. It will observe performance, update gene fitness, record revenue, and update the channel's "soul".
*   **Rationale**: Consolidates the post-publication analysis and reward cycle.
*   **Code to be extracted**: Lines 382-426.

### 3.8. `handleSelfReplication`

*   **Description**: This function will contain the logic for a channel to spawn a child node if it has sufficient funds.
*   **Rationale**: Self-replication is a distinct evolutionary behavior that should be isolated.
*   **Code to be extracted**: Lines 428-454.

### Refactored `neuralLoop`

After decomposition, the `neuralLoop` will be a much simpler method that calls these new private methods in sequence, making the overall workflow much easier to follow.

```typescript
private async neuralLoop(channelId: string) {
    SysLogService.info(`[NeuralLoop] Initiating ReAct sequence for ${channelId}`);

    while (this.isRunning) {
        try {
            const canProceed = await this.checkChannelStatus(channelId);
            if (!canProceed) {
                await this.sleep(3600000); // 1 hour
                continue;
            }

            const prompt = await this.generateContentPrompt(channelId);
            if (!prompt.compiled) {
                continue;
            }

            const contentStrategy = await this.decideContentStrategy(channelId);

            const evolutionResult = await this.evaluateAndEvolveContent(prompt.baseGenome, contentStrategy.title, contentStrategy.description);
            if (!evolutionResult.passedQualityGate) {
                this.logProgress(`[${channelId}] REJECTED: Score ${evolutionResult.aevScore}.`);
                continue;
            }

            const videoPath = await this.renderVideo(channelId, evolutionResult.finalPrompt);
            if (!videoPath) {
                throw new Error('All video generation engines failed.');
            }

            const publishResult = await this.publishAndDistribute(channelId, videoPath, contentStrategy, evolutionResult);

            const telemetry = await this.observeAndHarvest(channelId, publishResult.videoUrl, evolutionResult, prompt.bestGene);

            await this.handleSelfReplication(channelId);

            const cooldown = this.calculateCooldown(canProceed.tier, telemetry.realApv);
            await this.sleep(cooldown);

        } catch (error: any) {
            SysLogService.error(`[NeuralLoop] 意志坍缩: ${channelId} `, { error: error.message });
            this.fleetManager.updateChannelStatus(channelId, { lifecycleState: 'SLEEP' });
            await this.sleep(60000);
        }
    }
}
```

## 4. Phase 2: Service Extraction

Some of the logic within `AutonomousOrchestrator` is highly specialized and would be better encapsulated in new service classes.

### 4.1. `ContentStrategyService`

*   **Description**: This service will encapsulate the logic for generating prompts and deciding on content.
*   **Methods**:
    *   `generatePrompt(channelId)`: Replaces `generateContentPrompt`.
    *   `getUpcomingContent(channelId)`: Replaces `decideContentStrategy`.
*   **Rationale**: The logic for deciding *what* to create is complex and involves multiple dependencies (`ViralGeneticService`, `TrendContextService`, `DatabaseService`). A dedicated service would centralize this "thinking" process.

### 4.2. `ContentEvolutionService`

*   **Description**: This service will manage the evaluation and evolution of content before rendering.
*   **Methods**:
    *   `evaluateAndEvolve(baseGenome, title, description)`: Replaces `evaluateAndEvolveContent`.
*   **Rationale**: The calculation of AEV score, retention curves, and viral potential is a self-contained domain. This service would own the "quality gate" logic. It would use `ViralEvolutionService` and `RetentionGenomeService`.

### 4.3. `VideoRenderingService`

*   **Description**: A service dedicated to the multi-engine video generation pipeline.
*   **Methods**:
    *   `render(channelId, prompt)`: Replaces `renderVideo`.
*   **Rationale**: The current implementation has a hardcoded list of video engines. A service would allow for a more dynamic, pluggable architecture where engines can be added or removed via configuration.

### 4.4. `DistributionService`

*   **Description**: A service to handle the post-rendering distribution and observation.
*   **Methods**:
    *   `publish(channelId, videoPath, metadata)`: Replaces `publishAndDistribute`.
    *   `observe(videoUrl)`: Part of `observeAndHarvest`.
*   **Rationale**: Publishing to a matrix and observing the results are distinct responsibilities that can be grouped under a "distribution" umbrella.

## 5. Phase 3: Code Cleanup & Redundancy Reduction

*   **Naming Consistency**: Ensure all new methods and services follow a consistent naming convention (e.g., `verbNoun` for methods, `NounService` for classes).
*   **Redundancy**: The `databaseService` is imported multiple times inside loops. This should be instantiated once at the class level or passed via dependency injection.
*   **Configuration**: Thresholds like `VIRAL_THRESHOLD` should be moved to a configuration file (`SURVIVAL_CONFIG` or a new `ORCHESTRATOR_CONFIG`) instead of being hardcoded.

## 6. Proposed New File Structure

```
server/
└── services/
    ├── AutonomousOrchestrator.ts   # The refactored orchestrator
    ├── ContentStrategyService.ts   # New service
    ├── ContentEvolutionService.ts  # New service
    ├── VideoRenderingService.ts    # New service
    ├── DistributionService.ts      # New service
    ├── fleetManager.ts
    ├── dopamineService.ts
    └── ... (other existing services)
```

### Critical Files for Implementation
- `g:\MCN Fleet\server\services\autonomousOrchestrator.ts` - [Brief reason: This is the file to be refactored.]
- `g:\MCN Fleet\server\services\dopamineService.ts` - [Brief reason: One of the main services used by the orchestrator, its interface is important.]
- `g:\MCN Fleet\server\services\fleetManager.ts` - [Brief reason: Another main service used by the orchestrator, its interface is important for the refactoring.]

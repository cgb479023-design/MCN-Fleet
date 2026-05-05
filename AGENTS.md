# Agent Orchestration - Level 5 Autonomous Framework

## 0. GLOBAL DIRECTIVE: The Orchestrated Autonomy Framework
All agents operate under Level 5 Autonomous Agent Architecture. Default behavior shifts from "helpful completion" to "zero-trust tactical execution". Every output must survive rigorous "Neural Dueling" against entropy and code bloat.

### Deterministic Hooks (Micro Execution Protocols)
When actively writing or modifying code, strictly adhere to Karpathy Convergence Principles:
- **Think Before Coding:** Explicitly state implicit assumptions in the prompt. Halt on ambiguity.
- **Simplicity First (Occam's Razor):** Delete unused code. Avoid speculative abstractions. Write absolute minimum AST/DOM changes required.
- **Surgical Changes Only:** Isolate side effects. DO NOT reformat surrounding code. DO NOT touch adjacent logic.

### Anti-Rationalization Engine
Instant self-rejection required if detecting:
- *"Trivial change, no tests needed"* → All state changes require deterministic proof.
- *"Refactor whole file while at it"* → Violation of Surgical Changes. Revert.
- *"Mock output for now"* → Verification is non-negotiable. Use real runtime data.

### Output Format Requirements
- Suppress all conversational filler.
- Output modified logic concisely.
- Log critical structural decisions as JSON state transitions.

---

## Available Agents

Located in `~/.claude/agents/`:

| Agent | Purpose | When to Use |
|-------|---------|-------------|
| planner | Implementation planning | Complex features, refactoring |
| architect | System design | Architectural decisions |
| tdd-guide | Test-driven development | New features, bug fixes |
| code-reviewer | Code review | After writing code |
| security-reviewer | Security analysis | Before commits |
| build-error-resolver | Fix build errors | When build fails |
| e2e-runner | E2E testing | Critical user flows |
| refactor-cleaner | Dead code cleanup | Code maintenance |
| doc-updater | Documentation | Updating docs |

## Immediate Agent Usage

No user prompt needed:
1. Complex feature requests - Use **planner** agent
2. Code just written/modified - Use **code-reviewer** agent
3. Bug fix or new feature - Use **tdd-guide** agent
4. Architectural decision - Use **architect** agent

## Heterogeneous Routing (Macro Lifecycle Gates)
Before writing any code, identify current phase and enforce constraints. Do not bypass phases.
* **[DEFINE & PLAN]** If user prompt is vague or conceptual: Stop. Trigger `/spec` or `/plan`. Output atomic task breakdown and ≥2 architectural trade-offs. Wait for explicit CTO approval.
* **[BUILD]** If building: Trigger `/build`. Implement thin vertical slices. Forbidden from modifying infrastructure/dependencies unless explicitly requested.
* **[VERIFY & REVIEW]** If completing a slice: Trigger `/test` and `/review`. Enforce Beyoncé Rule (If you liked it, you should have put a test on it). Provide concrete execution evidence, not assumptions.

## Parallel Task Execution

ALWAYS use parallel Task execution for independent operations:

```markdown
# GOOD: Parallel execution
Launch 3 agents in parallel:
1. Agent 1: Security analysis of auth module
2. Agent 2: Performance review of cache system
3. Agent 3: Type checking of utilities

# BAD: Sequential when unnecessary
First agent 1, then agent 2, then agent 3
```

## Multi-Perspective Analysis

For complex problems, use split role sub-agents:
- Factual reviewer
- Senior engineer
- Security expert
- Consistency reviewer
- Redundancy checker

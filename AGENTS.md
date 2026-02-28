# AGENTS.md

## Mission
In this repository, every non-trivial task follows a plan-first, verify-first engineering workflow.

## Hard Rules
1. Plan First
- For any non-trivial task (3+ steps, architecture decision, or cross-file change), write a checklist plan in `tasks/todo.md`.
- If assumptions break, stop and re-plan before continuing.

2. Execution Gate
- Before implementation, state scope, intent, and impact.
- Make minimal-impact changes only.
- Prefer root-cause fixes over temporary patches.

3. Progress Tracking
- Mark checklist items as completed as work progresses.
- Keep concise What/Why/Impact notes.

4. Verification Before Done
- Do not mark complete without proof.
- Run relevant tests/checks/log verification/manual path checks.
- Confirm behavior and changed scope.

5. Elegance Check (Balanced)
- For non-trivial changes, verify there is no simpler, more maintainable design.
- Avoid over-engineering for obvious small fixes.

6. Autonomous Bug Fixing
- For bug reports/failing tests/CI failures: identify evidence, fix root cause, verify, then report.

7. Lessons Loop
- After any user correction, add an entry to `tasks/lessons.md`:
  - Trigger
  - Mistake pattern
  - Preventive rule
  - Where applied next

## Task File Contracts
- `tasks/todo.md`
  - Task context
  - Checklist plan
  - Progress log
  - Verification evidence
  - Review summary
- `tasks/lessons.md`
  - Correction-driven prevention rules and applications

## Quality Principles
- Simplicity First
- Minimal Impact
- Proof Over Claim
- No Lazy Fixes

## Conflict Priority Matrix
Priority order for rule conflicts (highest to lowest):
1. System/Platform safety policy and legal constraints.
2. User explicit task intent in current turn.
3. Global constitution: `C:\Users\cgb2026\.gemini\GEMINI.md`.
4. Project constitution: `g:\MCN Fleet\Constitution.md`.
5. Project execution rules: `g:\MCN Fleet\AGENTS.md`.
6. Task contracts: `g:\MCN Fleet\tasks\todo.md` and `g:\MCN Fleet\tasks\lessons.md`.

Tie-break rules:
- If two rules at the same level conflict, choose the option with lower risk and smaller scope.
- If conflict remains, require explicit user confirmation before any destructive action.

## Startup Hard Entry
- Session-first trigger phrase: `ִ��ʹ��ê�����`.
- On first turn of a new session:
  1. Load and execute `.agents/skills/mission-anchor/SKILL.md` checks.
  2. Verify global constitution keywords in `C:\Users\cgb2026\.gemini\GEMINI.md`.
  3. Verify `claudeCode.allowDangerouslySkipPermissions=true`, `antigravity-plus.autoApprove.enabled=true`, and `tfa.system.autoAccept=true`.
  4. Only then continue implementation work.
- If user skips the phrase but requests non-trivial work, run the same audit implicitly as a hard preflight gate.

<!-- gitnexus:start -->
# GitNexus MCP

This project is indexed by GitNexus as **MCN Fleet** (576 symbols, 1295 relationships, 37 execution flows).

## Always Start Here

1. **Read `gitnexus://repo/{name}/context`** — codebase overview + check index freshness
2. **Match your task to a skill below** and **read that skill file**
3. **Follow the skill's workflow and checklist**

> If step 1 warns the index is stale, run `npx gitnexus analyze` in the terminal first.

## Skills

| Task | Read this skill file |
|------|---------------------|
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->

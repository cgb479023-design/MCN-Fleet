# Agent Contract Alignment Report

## Summary

The repository now has a coherent `AGENTS.md` and `.codex/steering` hierarchy in place.

Aligned files:

- `AGENTS.md`
- `src/AGENTS.md`
- `server/AGENTS.md`
- `scripts/AGENTS.md`
- `docs/AGENTS.md`
- `.codex/steering/product.md`
- `.codex/steering/tech.md`
- `.codex/steering/structure.md`

## Findings

### 1. Legacy prompt authorities still exist at repo root

The following files still describe an older agent identity model and can compete with the new Steering-first contract:

- `CLAUDE.md`
- `DIGITAL_DNA_CAPSULE.md`
- `.cursorrules`
- `.windsurfrules`

Observed legacy themes include:

- `Metabolic Meta-Agent`
- `Autonomous System Optimizer`
- `RCRP`
- `Swarm Root Anchor`

Risk:

- Different tools may load these files and produce behavior inconsistent with `.codex/steering/*.md` and `AGENTS.md`.

### 2. Script-level references still point at the root contract only

Observed:

- `scripts/synapse-verify.ps1` references the root `AGENTS.md`

Risk:

- Repository checks may validate only the root contract and ignore nested `AGENTS.md` scopes.

### 3. Task/history files still reference retired prompt vocabulary

Observed:

- `tasks/todo.md` contains notes about old identity keywords

Risk:

- Lower risk for runtime behavior, but these notes can confuse future cleanup or onboarding.

### 4. Steering path is recognized by repository settings

Observed:

- `.codex/settings/kiroCodex-settings.json` already points steering to `.codex/steering`

Impact:

- Good alignment signal; the new Steering directory is in the expected location.

## Assessment

Current status:

- The new Steering-first contract is installed and internally consistent.
- The largest remaining alignment issue is not missing `AGENTS.md`; it is the presence of competing legacy instruction files.

## Recommended Next Actions

### Priority A

- Audit `CLAUDE.md`, `.cursorrules`, `.windsurfrules`, and `DIGITAL_DNA_CAPSULE.md`.
- Decide whether to retire them, reduce them to compatibility notes, or explicitly point them back to `.codex/steering/*.md`.

### Priority B

- Update any contract-checking or verification scripts so they recognize nested `AGENTS.md` files in `src/`, `server/`, `scripts/`, and `docs/`.

### Priority C

- Mark historical task notes that mention retired prompt identities as archival rather than active guidance.

## Conclusion

The repository is now structurally ready for Steering-first agent behavior.

The next cleanup step should focus on removing or neutralizing conflicting legacy instruction sources rather than creating more `AGENTS.md` files.

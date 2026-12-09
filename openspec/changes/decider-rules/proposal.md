## Why

The workbench chooses a model, an effort and a build mode at every session launch. Deciders (Jev and System One compatible ones, #36) make that choice. When none answers validly, work must still start, and it must not start as a careless session that skips files or verification. The built-in rules fallback is the last entry of every decider list. It also provides the work profiles and `fit` that #36 sends to deciders as context.

## What Changes

- A new pure package `@livespec/decider`. It has no I/O, no clock and no randomness, and depends only on `@livespec/contracts`. A repository guard pins this.
- **Work profiles**: the tag needs (`core` 1.0, `useful` 0.5) of a Shaping, a change main session, a scout, an implementer (unit areas from the plan and from its files), a reviewer (by persona) and a verifier.
- **`fit`**: `Σ weight × score / Σ weight`, with the threshold 0.6.
- **Tier by knowledge**: a knowledge score (0–3) is approximated from the work profile. It is turned into a tier by cut points computed from the latest knowledge scores against the mode's target tier mix, or by the pi-jev-pilot seed below 100 scores. `frontier` is reached only by the cut, and only when the project's frontier switch is on.
- **Model**: the best `fit` at or above 0.6 within the tier, then the cheaper model, then the caller's order. A reviewer or verifier avoids the implementer's model when another candidate exists. A tier without a usable candidate moves down, then up, and never to `frontier`.
- **Effort from the care the work needs**:
  - investigation, review and verification: `high`
  - Shaping, specify and plan work, retries: `xhigh`
  - implementation: by difficulty, `medium` / `high` / `xhigh`
  - risk floor `high`, ceiling `xhigh`, `xhigh` after a fallback move
  - never `low`, clamped to the efforts the chosen model offers
- **Build mode `auto` per unit**: subagent on a retry ("Retries always go to a subagent with a fresh session", 20-agents.md), when the change has 3 or more units, the unit's difficulty is at least medium, the main context is at least 60% full, or the main model's `fit` is below the threshold. Otherwise inline.
- **Fix-loop constraints**: steps per round (1–3 resume, 4 fresh session, 5 resume at `max`, then stuck). Round-4 candidates come only from higher tiers, or the highest allowed tier at `xhigh`.
- **Caller contract**: a helper runs the rules only when the decider list gave no valid answer. Every rules result names the rule that decided it.

## Capabilities

### New Capabilities
- `decider-rules`: work profiles, `fit`, knowledge score and cut points, and the rules fallback for the model, effort, build-mode and fix-loop decisions, as pure functions.

### Modified Capabilities
<!-- None: `domain-contracts` (DeciderPort, TagNeed, NEED_WEIGHTS, ModelCandidate) and `model-pools` (Candidates for a decision, Offered efforts) are consumed unchanged. -->

## Impact

- New package `packages/decider` (`@livespec/decider`), added to the root `devDependencies` and `bun.lock`.
- New repository guard test `tests/repo/decider-guard.test.ts`.
- No change to `@livespec/contracts` or `@livespec/model-pools`, no database, no config keys. The constants (threshold, targets, seed) are design values, not runtime settings.
- Consumers: `decider-system-one` (#36) calls the rules last and sends profiles and `fit` as context. `session-pool` and `change-lifecycle` use the build-mode and fix-loop steps.

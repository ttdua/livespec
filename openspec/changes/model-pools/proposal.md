## Why

Models are chosen per session by the decider list (D24), and prompt-cache misses dominate cost
(D27). Neither can work without one registry of the models the workbench may use: which agents and
models exist, their tier, scores and cost, whether an effort change breaks their cache, and whether
a slot is free. `decider-rules`, `decider-system-one`, `session-pool` and `orchestrator` are blocked
on it.

## What Changes

- New package `@livespec/model-pools` with its own `pools` migration set.
- **Orchestrator pool**: models reachable through pi-ai (`provider/id`, notes), checked against
  pi's model registry when added.
- **Worker pool**: ACP agents (command, args, skill delivery method, session limit, enabled). A
  start check runs `initialize`; discovery reads the `model` option (category `model`) of
  `session/new` and, per model, the `thought_level` option. Refresh keeps user edits and marks
  models that are no longer advertised as unavailable.
- **Per model**: tier, scores on the 14 capability tags and 4 operating traits, cost, the trait
  `effort-change-breaks-cache`, an optional session limit and an enabled flag. Edits come from the
  user, from a decider scoring, or from a measured cache loss.
- **Cache trait seeding** from pi's model registry (`compat.supportsMidConvoEffort`) and a fixed
  list of providers known to lose the cache.
- **Slots**: limits per agent, per model, and the app's total and shaping limits, plus one slot
  reserved for waking a session for the user. A candidate is listed only when every limit that
  applies to it has a free slot.
- The composition root migrates the `pools` set and binds the model pools service.

**Cache trait on the decider contract**
- From: a model scoring carries `effort-change-keeps-cache` (true, false or unknown).
- To: a model scoring carries `effort-change-breaks-cache` (true, false, or absent for no opinion).
- Reason: owner decision on #34 (2026-12-07). Most current models keep the cache, so only the
  exceptions are flagged.
- Impact: breaking for `DeciderPort.scoreModel` and its validation. No consumer exists yet
  (`decider-system-one` #36 is not built).

## Capabilities

### New Capabilities
- `model-pools`: orchestrator and worker pools, ACP start check and model discovery, per-model tier,
  scores, cost, cache trait and enabled flag, cache-trait seeding from pi's registry, slot limits and
  candidate listing.

### Modified Capabilities
- `domain-contracts`: "Decider decisions" and "Decider answer validation" carry
  `effort-change-breaks-cache` instead of `effort-change-keeps-cache`.
- `composition-root`: "Composition root" also migrates the `pools` set and binds the model pools
  service.

## Impact

- New: `packages/model-pools` (domain, store, service, ACP probe and pi registry adapters, fakes,
  fake ACP agent fixture).
- Changed: `packages/contracts` (`ModelScoring`, `validateModelScoring`, decider contract suite);
  `apps/web/src/lib/server/composition` (migrations, token, binding).
- New dependencies: `@agentclientprotocol/sdk` 2.13.0 and its required peer `zod` 4.6.7 (exact pins) in `@livespec/model-pools`. The SDK validates ACP messages with `zod`. It reuses
  `@earendil-works/pi-ai` 1.8.0, which the workspace already pins.
- Unblocks #35, #36, #42 and #44. The pools settings UI (#57) builds on the service.

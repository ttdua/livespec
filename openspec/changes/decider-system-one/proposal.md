## Why

Today `DeciderPort` has only a scripted fake and `decider-rules` has only the rules fallback, so no real decider can answer a model, effort, build-mode or scoring question. The workbench needs the global decider list of the design (Jev and System One compatible deciders, with rules as the built-in last entry) so that session creation, effort re-decision, build-mode and model scoring can be asked in one place, validated, recorded and published. `ui-settings-pools` (#58) is blocked on it.

## What Changes

- New package `@livespec/decider-system-one`: a decider list (entries with URL, model, API key variable name and timeout; strategy `ordered`, `round-robin` or `random`; rules always last), a System One HTTP client, a list service, a SQLite store and an in-memory fake.
- A valid answer is final: the service validates it with the `domain-contracts` validators and calls the rules only when every entry failed. Each decision is recorded with the answering entry and emits `decider.decided`.
- Effort is taken from a score, like a tier: `Σ rank × P̂` over the offered levels, mapped by per-mode cut points and a lowering margin that are stored data with a seed from the owner's pi-jev-pilot ledger. There is no risk floor, ceiling or `confidence` gate here.
- Effort re-decision for long sessions follows the owner comment of 2026-12-07 (milestones, flagged models, dedupe, no-op, failure keeps the level).
- Model scoring and build-mode questions per unit, and two single-call reads for the UI: the decider list with its strategy, and the recorded decisions of a change.

**Effort answer probabilities**
- From: `EffortDecision` carries `effort` and `reason`.
- To: it also carries an optional `probabilities` (level to 0..1), validated against the offered levels.
- Reason: the effort score and the "no hard threshold in code" rule need the distribution.
- Impact: non-breaking and additive; existing callers and scenarios are unaffected.

Out of scope: automatic tuning of cut points and margin (separate change), milestone detection and send order (`session-pool` #42), the pool trait and its seeding (`model-pools` #34), and the settings screens (`ui-settings-pools` #58).

## Capabilities

### New Capabilities
- `decider-system-one`: the global decider list, strategies, System One transport, answer validation, recording and `decider.decided`, effort score and levels, effort re-decision rules, scoring and build-mode questions, and the list reads.

### Modified Capabilities
- `domain-contracts`: the requirements `Decider decisions` and `Decider answer validation` gain the optional effort `probabilities`; no existing scenario is dropped.

## Impact

- New workspace package `packages/decider-system-one` (domain, `server`, `fakes`, SQLite migration set `deciders`); it depends on `@livespec/contracts`, `@livespec/decider` and `@livespec/store`.
- `packages/contracts`: `EffortDecision`, its validator and `ScriptedDecider` handling of `probabilities`.
- Composition root: binds the list service, the HTTP client and an environment reader; `AppConfig` is unchanged.
- No new third-party dependency; HTTP uses the platform `fetch`.

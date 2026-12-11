## Design Summary

Issue ttdua/livespec#36 has no open questions, so scope, out of scope, approved decisions and acceptance criteria are taken as settled (the issue, its owner comment of 2026-12-07 on effort re-decision, `20-agents.md` › Decider list, › Jev decides, › Model scoring, › Effort changes inside a session, › Effort change and prompt cache, and pi-jev-pilot `docs/jev-contract.md`). This document confirms how they fit the code that exists and records the few gaps found.

What the change delivers: one global, ordered-or-rotated list of System One compatible deciders that sits in front of the `decider-rules` fallback, for four kinds of decision (session model and effort, effort re-decision in a long session, build mode per unit, model scoring). A valid answer is final; an entry that times out, errors, is unreachable or answers invalidly is skipped; rules run only when every entry failed. Every decision is recorded with the entry that answered and emits `decider.decided`. The UI gets two single-call reads: the list with its strategy, and the recorded decisions of a change.

Existing specs this builds on (not altered, except the one additive change recorded under "Gaps"):
- `domain-contracts`: `DeciderPort` (four decisions, request ids, errors `timeout`, `unavailable`, `invalid-answer`), validators that already reject a model or effort that was not offered, `ScriptedDecider`, and the `decider.decided` catalog event.
- `decider-rules`: the rules (`decideSessionByRules`, `decideBuildMode`, the effort rules) and the caller helper `orRules`, which already guarantees that rules do not run after a valid answer.
- `model-pools`: eligible candidates with tier, scores and cost; `applyScoring`; the `effort-change-breaks-cache` trait that gates effort re-decision.
- `usage-metrics`: consumes `decider.decided` facts (answers per entry, fallbacks, failures).
- `app-config`: no module reads the environment; the key value must come through the composition root.

## Alternatives Considered

### Alternative A: New package `@livespec/decider-system-one` next to `@livespec/decider`
- **Approach**: pure domain (list, strategy, request building, answer mapping, effort re-decision policy) plus a `server` entry (HTTP client, SQLite store, service) and a `fakes` entry, mirroring `model-pools`. It depends on `@livespec/decider` for rules and `orRules`.
- **Pros**: the `decider-rules` guard (only `@livespec/contracts` imports, no impure calls in `packages/decider/src`) stays intact; same layout as the other module packages.
- **Cons**: one more package.
- **Why not chosen**: this is the chosen approach.

### Alternative B: Add the list and HTTP client inside `@livespec/decider`
- **Approach**: extend the existing package.
- **Pros**: no new package.
- **Cons**: the purity guard of `decider-rules` would have to be relaxed (HTTP, SQLite, clock, randomness); rules stop being cheaply reusable.
- **Why not chosen**: it weakens a specified requirement for no gain.

### Alternative C: Make each entry a separate DI-registered `DeciderPort` and let callers loop
- **Approach**: no list service; each caller walks the entries.
- **Pros**: smallest service.
- **Cons**: strategy, validation, recording and events get duplicated per caller (`session-pool`, `orchestrator`, `build`), and "no rule after a valid answer" is not enforced in one place.
- **Why not chosen**: the list must be one seam.

## Agreed Approach

Alternative A. Each list entry is a `DeciderPort` (the System One HTTP adapter, or `ScriptedDecider` in tests). A `DeciderListService` walks the entries in the order the strategy gives, validates through the existing validators, and calls the rules thunk it is given only when every entry failed. It records each decision and publishes `decider.decided` with the application-supplied project, change and request identifiers. Entries and strategy are domain settings in SQLite (module `deciders`), as `30-platform.md` §6 requires. The API key is stored only as a variable name; the value is read at call time through an injected environment reader bound in the composition root.

## Key Decisions

1. **Transport follows pi-jev-pilot's contract**: HTTPS or loopback URL, no credentials in the URL, no redirects, no retry (one request per entry per decision), per-entry timeout including a stalled body, response body capped at 256 KB, bearer key from the named variable, and a client that never throws and never puts the key, headers or body in an error. A missing key variable makes the entry unavailable, not a crash.
2. **Questions map onto System One's `choice` and `noul` answers**: session model and effort as choices over the offered candidates and efforts; build mode as a choice; scoring as a tier choice plus a `noul` per capability tag and trait. Answers are validated by the existing `@livespec/contracts` validators; anything else is `invalid-answer` and the next entry is asked.
3. **Strategy**: `ordered` always starts at entry 1; `round-robin` rotates the start per request with an in-memory cursor (reset on restart, no persistence); `random` takes an injected random source so the domain stays pure. A disabled entry is skipped without being counted as failed.
4. **Scoring has no rules fallback**: if every entry fails, the model keeps its seeded or user values, the result is an error, and `decider.decided` is still emitted with entry `rules` and all entries in `failedEntries`. User overrides stay owned by `model-pools` (source precedence); this change only returns the scoring and does not write the pool.
5. **Effort re-decision follows the owner comment, with the level taken from a score**: asked only for a main or Shaping session, only when the model is not flagged `effort-change-breaks-cache`, only on the closed milestone list (phase transition, gate decision, answer to a stuck report or scope decision), one call per milestone id (retries and replays reuse the recorded decision), nothing sent when the resulting level equals the current one, fix-loop round 5 fixed at `max` with no call, and on failure or timeout the current effort stays with no retry. Milestone detection and send order stay in `session-pool` (#42); this change owns the call rules, the dedupe and the level mapping of decision 8.
6. **Reads for the UI**: `listDeciders()` returns entries (no key value) and strategy; `listDecisions(changeId)` returns the recorded decisions of a change, each with kind, answering entry or `rules`, failed entries, request id and instant. One call each, one query per table.
7. **Observability**: each decision runs in a `deciders.<kind>` span through the `Tracer` port; the key never appears in a span or log.
8. **Effort level from a score, like a tier (decided with the owner)**: Jev decides completely and no rule runs after a valid answer, so there is no risk floor, no ceiling rule and no `confidence` in this change (pi-jev-pilot never gates on `confidence` either; ADR 0002). Jev's answer carries a probability per offered level. The effort score is `Σ rank(level) × P̂(level)` over the offered levels `low…xhigh` (ranks 0 to 3, `P̂` renormalised over the offered levels), rounded to 3 decimals, and the level comes from per-mode cut points `lowMax`, `mediumMax` and `highMax` (a score at a cut goes to the lower level). The cut points and the hysteresis below are data in SQLite with a seed, never constants in the logic; the decision record stores the probabilities, the score, the cut points used and the level. When an entry gives no probabilities (a compatible decider that answers only a level), its level is used as is.
9. **Seed and hysteresis**: the owner chose a 10/30/40/20 target mix of low/medium/high/xhigh. Cut points are the effort-score values at the cumulative 10%, 40% and 80% positions (the same position rule as the tier cut points of `decider-rules`) over the owner's real pi-jev-pilot ledger (1988 answered main decisions): `lowMax` 0.38, `mediumMax` 0.98, `highMax` 1.83, the same for the three modes (the realised mix on that ledger is 10.2/29.8/40/20). In that ledger the risk floor fired on 12 of 1950 decisions and raised none, so the level distribution comes from Jev's own answers and the seed sets the mix the owner wants; no risk rule is involved. The sample is a pi coding workload, not livespec's, so the seed is a starting point. Lowering effort needs the score to pass a cut by an extra `lowerMargin` (seed 0.1), which replaces the earlier confidence bars. Automatic tuning of cut points and margin is a separate change; here they are only parameterised, stored and recorded so it has data.

## Gaps found (no scope change; to confirm)

1. **Probabilities in the effort answer.** `EffortDecision` in `domain-contracts` has only `effort` and `reason`; decision 8 needs an optional `probabilities` (level to 0..1) filled by the System One adapter, and the effort validator accepts it only with offered levels as keys and finite values in 0..1. This is one additive change to the `DeciderPort` requirement; no existing scenario changes. Without it the score cannot be computed and the owner's "no hard threshold in code" rule cannot be met.
2. **`app-config` has no decider section.** Recommended: no config section at all; the list is a SQLite domain setting and the environment reader is a composition-root binding, so `AppConfig` stays unchanged.

## Open Questions

None from the issue. Gap 1 is the only change to an existing spec and is confirmed by approving this gate; gap 2 is an assumption recorded here.

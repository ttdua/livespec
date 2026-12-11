## Context

`domain-contracts` already defines `DeciderPort`, validators that reject unoffered models and efforts, `ScriptedDecider` and the `decider.decided` event. `decider-rules` provides the pure rules and `orRules`. `model-pools` provides candidates and `applyScoring`. `@livespec/decider` may import only `@livespec/contracts`, so the list, the transport and the store cannot live there. No module may read the environment (`app-config`), and runtime settings that are domain data live in SQLite.

## Goals / Non-Goals

**Goals:**
- One seam that answers the four decision kinds from the list, with rules only after every entry failed.
- Record every decision with the answering entry and publish `decider.decided`.
- No decision threshold as a constant in logic: cut points and margin are data with a seed.

**Non-Goals:**
- Automatic tuning, milestone detection, slot checks, applying a scoring to a pool, and UI.

## Decisions

1. **New package, three entries.** `@livespec/decider-system-one` has a pure `domain` (list, strategy order, effort score and level, re-decision policy, wire mapping), a `server` entry (service, HTTP client, SQLite store) and a `fakes` entry (in-memory store, scripted transport), like `model-pools`. Alternative: extend `@livespec/decider`, rejected because it would break its purity guard.
2. **Entries are `DeciderPort`s.** The service asks each entry through the port, so `ScriptedDecider` stands in for System One in tests and other adapters can be added. The service owns order, skipping, validation, recording and events; callers pass the rules as a thunk and get `{ source, value, entry, failedEntries }` back through `orRules`.
3. **Strategy.** `ordered` starts at entry 1; `round-robin` rotates a start index kept in memory; `random` takes an injected random source. Disabled entries are skipped without counting as failed. A failed entry never ends the walk.
4. **Transport (System One).** One POST per entry per decision, bearer key read at call time from the named variable through an injected reader, HTTPS or loopback only, no credentials in the URL, no redirects, no retry, timeout covering the body, body capped at 256 KB, and errors that never contain the key, headers or body. Failures map to `timeout`, `unavailable` or `invalid-answer`. Alternative: a retry on timeout, rejected as in pi-jev-pilot because it cannot fit the latency budget.
5. **Wire mapping.** Session model and effort, build mode and the scoring tier are `choice` questions over the offered options; each scoring tag and trait is a `noul`. Requests carry the context the issue lists (work profile, mode and target mix, attempts, models tried, candidates with tier, scores and cost, offered efforts). Risk is a plain context field and drives nothing.
6. **Effort level from a score.** `score = round3(Σ rank(l) × P̂(l))`, ranks `low` 0 to `xhigh` 3, `P̂` renormalised over the offered levels. Cut points `lowMax`, `mediumMax`, `highMax` per mode map the score to a level (a score at a cut goes to the lower level). Lowering below the session's current level needs the score to clear the cut by `lowerMargin`. An answer with no probabilities uses its level as is. Seed: the cut points that give a 10/30/40/20 mix of low/medium/high/xhigh over the owner's pi-jev-pilot ledger (1988 answered main decisions): 0.38, 0.98, 1.83 and margin 0.1, the same for the three modes; the mix is the owner's choice and the sample is a pi coding workload, so the seed is a starting point.
7. **Settings as data.** SQLite tables under module `deciders` hold entries (id, URL, model, key variable name, timeout, enabled, position), the list strategy, the effort parameters per mode (with seed rows) and the decision records. No `AppConfig` section. The key value is never stored.
8. **Re-decision policy.** A pure function takes session kind, trait flag, milestone kind and id, current level and fix round, and returns `ask`, `keep` with a reason, or a fixed level (`max` at fix round 5). The service dedupes on the milestone id through the decision records, so retries and replays return the recorded decision; failure or timeout returns `keep`.
9. **Records and events.** Each decision is stored with kind, request id, answering entry or `rules`, failed entries, answer, and for effort the probabilities, score, cut points used and level. The event `decider.decided` is published after the record is stored, with project and change ids supplied by the caller; a failing bus does not fail the decision.
10. **Scoring has no rules fallback.** If every entry fails the result is an error, still recorded and published with entry `rules`. Applying a scoring to the pool stays with the caller through `model-pools`.
11. **Reads.** `listDeciders()` returns entries without key values and the strategy; `listDecisions(changeId)` returns the records of a change, each in one query per table.
12. **Contract change.** `EffortDecision` gains optional `probabilities`; the validator accepts it only with the offered levels as keys and finite values in 0..1, and `ScriptedDecider` returns it unchanged.
13. **Traced.** Each decision runs in a span `deciders.<kind>` through the `Tracer` port, with the entry id as attribute and the error code on failure.

## Risks / Trade-offs

- [Seed from a different workload] → recorded probabilities, scores and cut points per decision give the tune change its data; seeds are rows, not code.
- [A slow entry delays every decision] → per-entry timeout, no retry, and the next entry is asked immediately; the sum of timeouts is bounded by the list length.
- [Round-robin cursor resets on restart] → acceptable, it only affects which entry is asked first.
- [Key variable missing] → the entry is `unavailable` and skipped, never a crash or a log of the value.
- [Two writers on the list] → mutations run serially, as in `model-pools`.

## Context

- `session-pool/src/server/effort-ask.ts` (`askEffort`) builds `EffortDecisionRequest` with `context: ""`; the `DecisionContext` carries the risk signals (`sessionRiskSignals`, #183) and the batch triggers (#160). `decider-system-one/src/server/requests.ts` (`effortRequestFor`) encodes the target mix, risk signals and triggers into `context`; `domain/wire.ts` (`effortWire`) sends `sessionId`, `currentEffort`, `targetMix`, `riskSignals` (`{ signal, means }`), `triggers` and a Choice `effort` question.
- The launch request (`session-pool/src/server/launch-decision.ts`) carries `role`, `phaseKind`, `needs`, `brief`, `facts` (`workFactsOf(rec.work, rec.priority)`); `sessionWire` sends `workProfile`, `work`, `facts`, `riskSignals` with Score questions from `SESSION_RUBRIC` (`domain/rubric.ts`, version 2 since #183, fingerprints of 1 and 2 pinned in `domain/rubric.test.ts`).
- `server/effort-decision.ts` (`askBatch`) maps the score with `effortLevel` (lowering check against `ctx.current`), then applies `riskFloor` with the signals; `fixedBatch` records fix-round-5 policy decisions (entry `rules`, non-null answer); a kept failure has answer `null` (`server/effort-record.ts`).
- The session record keeps `brief`, `work`, `priority`, `createdAt` and the phase kind it was opened with. Decision rows have `rubric_version` (set for session records only) and the `decider_decisions_session (session_id, occurred_at)` index.
- Inputs: `InputQueue.list({ sessionId })` returns a session's Inputs in position order with `class`, `text`, `idempotencyKey`, `enqueuedAt`. The context Input keys are `change:<id>:context` (`changes/src/server/start.ts`, `contextKey`) and `shaping:<id>:context:<session>` (`session-pool/src/server/shaping-sessions.ts`, `shapingContextKey`).
- Unit attempts and reviews are projected by `usage` (`FactRepository.list({ from, to, changeId })`).
- Tuning: `domain/tuning/creation.ts` pairs a creation score with the first triggered decision; `mix.ts` counts every effort record in `noopShare`/`rulesFallbackShare`; `server/tuning-overview.ts` exposes `creationGapByRole`.

## Goals / Non-Goals

**Goals:** see brainstorm.md: the creation work block plus a bounded timeline and the triggers, one Score scale under rubric v4, gap per rubric version.

**Non-Goals:** no DB migration, no new dependency, no UI, no tier re-decision, no change to cut points, margin, risk floor, trigger kinds, batching or eligibility.

## Decisions

### D1. Additive optional fields on `EffortDecisionRequest` (public contract in `@livespec/contracts`)
New optional fields: `role`, `phaseKind`, `brief`, `facts`, `events` (the caller's timeline events, with a `truncated` flag) and `timeline` (the merged one the service sends). Typed fields, not more JSON in `context`, because brief and facts are already typed on `SessionDecisionRequest`. `context` keeps the decider-internal parts (risk signals, triggers). Optional, so existing callers and fakes compile.

### D2. Split by data owner, merge in the decider
- The pool sends what it owns: `role`, current phase, `brief`, `facts`, risk signals (unchanged) and `events` (`input`, `attempt`, `review`).
- The service reads its own records in `askBatch`, only when it will ask an entry (`DeciderStore.sessionRecords(sessionId, limit)`) and turns them into `decided` events: the session record → `creation` (used tier, else requested; effort level), each effort record → level and trigger kinds.
- A pure domain function `mergeTimeline(decided, callerEvents, callerTruncated)` sorts by instant, keeps the creation event first, keeps the latest `TIMELINE_MAX_EVENTS - 1` others, cuts Input texts, and sets `truncated`. `effortRequestFor(req, ctx, timeline)` takes the merged timeline, so the wire only serialises. A session request's state holds an empty timeline and no triggers, so both requests name the fields the shared instruction inspects.
- Rejected: the pool reading decider records (crosses ownership).

### D3. Current phase and outcomes through a port
A new pool port `ChangeProgress` with `phase(changeId)` and `outcomes(changeId, since, limit)`, bound by the composition root to the change repository and `FactRepository.list`. Read at request time, so there is no race with the phase milestone itself (an event subscriber that updates the stored phase would race it). Shaping sessions skip the port.

### D4. Input events from the queue
The pool reads the session's delivered Inputs (`deps.queue.list({ sessionId }, { states: ["delivered", "read", "acknowledged"] })`) and keeps those that are not the context Input (key `change:<id>:context` or `shaping:<id>:context:<session>`) and not the Inputs of the triggers it sends (by `inputId`). Facts are `workFactsOf(withRisk(rec.work, signals), rec.priority)`, as the launch builds them, so `risky` matches. Texts are cut to `TIMELINE_INPUT_MAX_CHARS` in the pool too, so a long Input is never carried further than needed.

### D5. Bounds (owner-approved defaults, named constants)
`TIMELINE_MAX_EVENTS = 20`, `TIMELINE_INPUT_MAX_CHARS = 500` (in `@livespec/contracts`, next to `MAX_FACT_FILES`: `session-pool` must not import the decider root), `WORK_CONTEXT_TIMEOUT_MS = 2000` (session-pool). The decider reads at most 20 of its own records. Each pool source sends its latest 20 events with a cut flag; the merge applies the final bound. Documented as provisional, to revisit with tuning data.

### D6. Failures never block the decision
The pool runs the phase, outcomes and Input reads in parallel, each raced against `deps.timers.after(WORK_CONTEXT_TIMEOUT_MS)`; a failed or late read leaves its part out (stored phase, or no events of that source) and logs a warning with the part and error name (`timeout` when late); a late answer is ignored. A failed `sessionRecords` read leaves out the `decided` events with a warning. A failure to read the effort parameters still fails as today.

### D7. Shared Score question, no current effort, rubric v4
- `effortWire` sends `workProfile`, `work`, `facts`, `riskSignals`, `timeline`, `triggers` (no `sessionId`, `currentEffort`, `targetMix`) and the `effort` Score question from `SESSION_RUBRIC` with the offerable levels in rank order; `effortFrom` reads it with `readLevels`. With fewer than 2 levels the question is omitted, as in `scoreQuestions`.
- `SESSION_RUBRIC.effortInstruction.inspect` gains `timeline` and `triggers`; the focus gains: "Judge the care the remaining work needs: let failures and findings in the timeline raise it, and lower it only when the timeline shows the work is simpler than judged." `RUBRIC_VERSION = 4` (version 3 went to #182, which landed on main first); the test keeps the v1, v2 and v3 fingerprints and pins v4.
- The current level stays in the request (`currentEffort`) for the service's lowering check, but is not sent to the entry. An entry's effort answer without probabilities is invalid (Score answer validity). `workProfile` omits the tag needs (they serve the model choice).

### D8. Single offerable effort makes no call
In `decideRedecision`, after the fix-round-5 rule and the eligibility keeps, when `offerableEfforts(ctx.supportedEfforts)` holds no level the current level is kept with no record; when it holds one level, `decideBatch` records it through `fixedBatch` with reason `single offered level` (entry `rules`, non-null answer, no score, no lowering check, no risk floor: nothing can be raised above the only level). Its triggers count as decided.

### D9. Effort records keep the rubric version
`effort-record.ts` `baseDraft` sets `rubricVersion: RUBRIC_VERSION` on every effort record. The column exists; no migration.

### D10. Tuning per rubric version
- `creationPairs` pairs a session decision only with triggered decisions of the same rubric version (absent = 0); each pair carries its version.
- The overview replaces `creationGapByRole` with `creationGap: readonly { rubricVersion; byRole }[]`; the raised/lowered shares and the raise guard use pairs of the current version.
- `noopShare` and `rulesFallbackShare` count effort records only when triggered and not a policy record (`isPolicyRecord`: entry `rules`, non-null answer); kept failures still count. Settles #160 follow-up 2.
- #160 follow-up 1 (`insertDecision` savepoint): no change; no new caller in an outer transaction.

## Risks / Trade-offs

- [Usage facts lag the events (async projector)] → the timeline may miss the last attempt or review; the batch triggers carry the newest signal.
- [Larger request per re-decision] → bounded by the stored brief bound, 20 events and 500 characters per Input; at most one re-decision per step.
- [Input texts may hold user content sent to the decider entries] → the same entries already receive trigger texts (#160) and the brief; never stored on records or logged.
- [Overview shape change (`creationGapByRole` → `creationGap`)] → no UI consumer today.
- [Rubric v4 restarts the tuning windows] → no release exists.

## Migration Plan

No schema migration. Rollback is a revert. Effort records without a rubric version count as version 0 and never pair with v4 session decisions.

## Open Questions

None.

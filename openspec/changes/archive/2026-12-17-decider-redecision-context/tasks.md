## 1. Contract: effort request context fields

Blocked by: none

- [x] 1.1 Add the optional `EffortDecisionRequest` fields `role`, `phaseKind`, `brief`, `facts`, `events`, `timeline` and the types `TimelineEvent`, `TimelineEvents` in `packages/contracts/src/ports/decider/port.ts` (design D1); export them from the package root; keep `validateEffortDecision` and the fake compiling; test that a request without the new fields still validates

## 2. Decider: rubric v3, timeline, Score effort question

Blocked by: 1

- [x] 2.1 `domain/rubric.ts`: effort instruction inspects `timeline` and `triggers` too, focus sentence added; `RUBRIC_VERSION = 3`; `domain/rubric.test.ts` keeps v1 and v2 fingerprints and pins v3 ("Effort instruction names the timeline", "Version 1 is kept in the fingerprints", "Version 3 keeps the levels", "Edit without a version bump fails")
- [x] 2.2 New pure `domain/timeline.ts`: `TIMELINE_MAX_EVENTS`, `TIMELINE_INPUT_MAX_CHARS`, `decidedEvents(session, efforts)`, `mergeTimeline(...)` ("Timeline orders decisions and outcomes", "Timeline is bounded and keeps the creation decision", "Caller truncation is kept", "Input text is cut")
- [x] 2.3 `domain/wire.ts` `effortWire`/`effortFrom`: state `workProfile`, `work`, `facts`, `riskSignals`, `timeline`, `triggers`; no `sessionId`, `currentEffort`, `targetMix`; Score `effort` question read with `readLevels`, omitted below 2 levels; update every existing test asserting the old effort state or a Choice effort answer in the same commit ("Re-decision carries the creation brief", "Effort request without context parts", "Effort request asks a Score question", "Creation and re-decision share the effort question")
- [x] 2.4 Store read `sessionRecords(sessionId, limit)` on `DeciderStore`, SQLite and memory stores, store contract ("Records of a session in fixed queries")
- [x] 2.5 `server/effort-decision.ts` + `server/requests.ts`: read the session's records in `askBatch` (only with a session, only when an entry is asked), merge the timeline, failure leaves out `decided` events with a warning ("Failed record read does not block"); `server/effort-record.ts` sets `rubricVersion` on every effort record ("Effort record keeps the rubric version")
- [x] 2.6 Single offerable effort (rule in `domain/redecision.ts`): no call, policy record with reason `single offered level`, no lowering check, no risk floor; no offerable effort keeps the level ("Single offered effort at a re-decision", "Single offered effort below the current level")

## 3. Tuning: per-version pairs and trigger-based shares

Blocked by: 2

Runs after group 2, which raises the rubric version these filters read.

- [x] 3.1 `domain/tuning/creation.ts`: pairs within one rubric version; `creationGapByVersion` ("Gap per rubric version", "Versions are never paired across")
- [x] 3.2 Raised/lowered shares, the raise guard and the revert check use current-version pairs (`cut-set-step.ts`, `revert-check.ts`, overview) ("Older rubric pairs do not count in the raised share", "Current rubric pairs count in the raised share", "No current-version pairs cause no revert")
- [x] 3.3 `domain/tuning/mix.ts` + `triggered.ts`: shares count triggered, non-policy effort records ("Shares ignore records without a trigger", "Policy decisions count in no share")
- [x] 3.4 `server/tuning-overview.ts`: `creationGap` per version replaces `creationGapByRole` ("Overview of a mode", "Chat decision counts in the creation gap", "Gap per rubric version")

## 4. Session pool: work context and events

Blocked by: 1, 2

- [x] 4.1 New `ChangeProgress` port and `progress` dep in `packages/session-pool/src/server/deps.ts`; `FakeChangeProgress` in `src/testing`, wired in `testing/testbed.ts`
- [x] 4.2 New `server/effort-context.ts`: role, current phase, brief, facts, Input events (without the context Input and the batch's Inputs), attempt/review events; parallel reads with a 2 s timeout; fallbacks and warnings; used by `server/effort-ask.ts` ("Milestone request carries the launch brief", "Outcomes since creation are sent", "Inputs are sent without the context and the batch", "Shaping session sends Inputs and no outcomes", "Sources are bounded with a flag", "Failed progress read keeps the decision", "Hanging progress read is a failure")

## 5. Composition: bind change progress and end-to-end check

Blocked by: 3, 4

- [x] 5.1 New `apps/web/src/lib/server/composition/change-progress.ts` (`phase` from the change repository, `outcomes` from `createFactRepository` on the `StoreToken` handle, latest `limit` with cut flags); bind in `wire-sessions.ts`; tests in `tests/web/composition/change-progress.test.ts`
- [x] 5.2 Composition test in `tests/web/composition/milestones.test.ts`: a phase milestone's effort request carries the launch brief, the new phase, a timeline starting with the creation decision, no current effort, and a Score `effort` question (acceptance: "A milestone request of a change main session carries the same brief as its launch request")
- [x] 5.3 Run `bun run check` and fix every failure

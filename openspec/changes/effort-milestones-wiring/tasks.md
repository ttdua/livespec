## 1. Requests plan and send milestone triggers

Blocked by: none

- [x] 1.1 Add the optional `trigger` (`{ kind: "gate" | "answer"; id: string }`) to `PlannedInput` in `packages/requests/src/domain/decision.ts` and a pure helper that picks it from the request kind and round (design D1, D2)
- [x] 1.2 Set the trigger in `decideAnswer` (`domain/answer.ts`) and `decideRequestChanges` (`domain/rounds.ts`); discussion (`domain/thread.ts`) stays without one; domain tests for every scenario of "Gate decision milestone" and "Stuck and scope answer milestone"
- [x] 1.3 Add the optional `trigger` to `RequestInputs.enqueue` (`server/ports.ts`), pass it in `server/effects.ts`, record it in `RecordingRequestInputs` (`fakes/ports.ts`); service tests for "Inputs reach the asker" (main session fallback with trigger, failed enqueue keeps the answer)

## 2. Changes send the phase entry Input

Blocked by: none

- [x] 2.1 Add the `PhaseEntries` port and the optional `trigger` (`{ kind: "phase"; id: string }`) on `InputSink.enqueue` (error widened with `session-not-found`) in `packages/changes/src/server/ports.ts`; add `phaseEntries` to `ChangesServiceDeps`; add `FakePhaseEntries` (records calls, can fail) and record the trigger in `FakeInputSink` (`fakes/ports.ts`, `fakes/index.ts`); wire both in `server/test-support.ts`, `server/in-unit.test.ts` and `tests/web/dev-fixture/board-seed.test.ts`
- [x] 2.2 New `server/phase-entry.ts`: key helper `change:<id>:phase:<phaseId>:<iteration>`, `deliverPhaseEntry` (render, enqueue with optional trigger, log failures with ids and code, skip with a warning when no main session) (design D3, D5)
- [x] 2.3 Call it after commit from `nextPhase` and from `returnToPhase` on outcome `moved` (`server/phases.ts`), never from `recordMerge` or on `stuck-raised`; tests for every scenario of "Phase entry Input" and "Phase entry failures after commit"
- [x] 2.4 In `server/start.ts` `openAndDeliver`, enqueue the current position's phase entry after the context (no trigger at the Start position, `phase` otherwise) (design D4); tests for every scenario of the modified "Main session"

## 3. Composition routes milestones through the session pool

Blocked by: 1, 2

- [x] 3.1 New `apps/web/src/lib/server/composition/phase-entries.ts`: `phaseEntriesOf` builds the `PhaseEntries` adapter from the packs repository, the skills materialiser and codec, and `renderPhaseEntry` (design D7); unit tests in `tests/web/composition/phase-entries.test.ts` (bundled pack, https and ssh git pack repo names, folder pack names, missing version → `unavailable`, unknown skill names skipped, skill paths absolute)
- [x] 3.2 `inputSinkOf` (`changes-adapters.ts`) and `requestInputsOf` (`requests-adapters.ts`) take a lazy pool getter: a trigger → `SessionPool.enqueue`, none → the Input queue as today (design D6); bind them and `phaseEntries` in `wire.ts` and `wire-requests.ts`, with an `AppAdapters.phaseEntries` override for tests
- [x] 3.3 Composition tests for the scenarios of the modified "Input delivery through the pool" in a new `tests/web/composition/milestones.test.ts` (scripted ACP + decider transport from `tests/web/support/sessions.ts`): phase entry and repeated entry with one effort request, gate and Stuck answers through the pool, a pool refusal logged, trigger-less Input stays on the queue; fix existing `tests/web` assertions affected by D6
- [x] 3.4 Run `bun run check` and fix every failure

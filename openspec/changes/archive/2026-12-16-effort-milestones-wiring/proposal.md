## Why

`session-pool` re-decides a main session's effort only when an Input reaches it through `SessionPool.enqueue` with a milestone trigger (`phase`, `gate`, `answer`). No producer passes one: `@livespec/changes` and `@livespec/requests` enqueue straight into the Input queue, so no milestone is stored, `decideEffort` is never called at a milestone, and `decider-tuning` has no first-milestone decisions. #160 (`effort-triggers`) has merged the trigger API, so the producers can now be wired.

## What Changes

**Phase entry Input**
- From: no production code sends a phase entry message; `role-prompts` › *Phase entry message* has no caller.
- To: every phase entry of a running change (`nextPhase`, and a `returnToPhase` that moves the change) enqueues the rendered phase entry message to the change's main session with the effort trigger `phase`, id stable per change, phase and iteration. Start enqueues the first phase entry after the context package, without a trigger.
- Reason: the agent gets its phase guidance and the decider re-decides effort at every phase entry.
- Impact: non-breaking; `@livespec/changes` gains a `PhaseEntries` port and an optional trigger on `InputSink`.

**Request answer milestones**
- From: the `answer` Input of every request kind goes into the Input queue without a trigger.
- To: answering a gate request (Define, Plan, Ship gate, Shaping review) or requesting changes on it carries the trigger `gate`, one id per request and round; answering a Stuck or scope-decision request carries the trigger `answer`, one id per request. Other Inputs are unchanged.
- Reason: gate decisions and stuck/scope answers are effort milestones of `session-pool`.
- Impact: non-breaking; `PlannedInput` and `RequestInputs` gain an optional trigger.

**Composition**
- The changes and requests Input adapters send an Input that carries a trigger through `SessionPool.enqueue`; Inputs without a trigger keep using the Input queue unchanged. A failed enqueue is logged and never refuses the committed phase move or answer.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `change-lifecycle`: Start also enqueues the first phase entry; every later phase entry enqueues the phase entry Input with the `phase` trigger.
- `requests`: Inputs of gate answers, gate change requests and Stuck/scope-decision answers carry their milestone trigger.
- `session-pool`: *Input delivery through the pool* names the production producers of milestone triggers and how they reach the pool.

## Impact

- `packages/changes`: `server/ports.ts` (`InputSink` trigger, new `PhaseEntries` port), `server/start.ts`, `server/phases.ts`, new phase entry delivery module, fakes.
- `packages/requests`: `domain/decision.ts` (`PlannedInput.trigger`), `domain/answer.ts`, `domain/rounds.ts`, `server/ports.ts`, `server/effects.ts`, fakes.
- `apps/web/src/lib/server/composition`: `changes-adapters.ts`, `requests-adapters.ts`, `wire.ts`, `wire-requests.ts`, new phase entry renderer adapter (packs, prompts, skills materialiser).
- No schema migration, no new dependency (`apps/web` already depends on `@livespec/prompts`, `@livespec/packs`, `@livespec/skills`, `@livespec/session-pool`). No UI change, so no user journey.

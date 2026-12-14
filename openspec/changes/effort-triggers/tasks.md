## 1. Trigger vocabulary and context (decider-system-one domain, additive)

Blocked by: none

- [x] 1.1 Add `EFFORT_TRIGGER_KINDS`, `MILESTONE_KINDS`, `EffortTriggerKind`, `EffortTrigger` (`kind`, `id`, `text`) and `isMilestoneKind` in `packages/decider-system-one/src/domain/triggers.ts`, exported from the package root
- [x] 1.2 Extend `encodeDeciderContext` / `decodeDeciderContext` (`domain/context.ts`) with `triggers` (`kind`, `text`), cutting texts to 2000 characters and keeping the latest 20; a malformed or missing `triggers` decodes to none; `server/requests.ts` passes `triggers: []` for now
- [x] 1.3 Send `triggers` in the effort wire state (`domain/wire.ts`), none in the session wire; tests for *Effort request carries the batch* (wire part) and *Trigger text and count are bounded* (context part)

## 2. Decision trigger records and storage (decider-system-one)

Blocked by: 1

- [ ] 2.1 Replace `milestoneId` / `milestoneKind` by `triggers` on `DecisionRecord` (`domain/records.ts`) and update the mechanical readers and writers in the same task: `server/effort-record.ts` (milestone → one trigger), `server/effort-decision.ts` (dedupe lookup through the new store method), `domain/tuning/samples.ts`, `domain/tuning/creation.ts`, `domain/tuning/margin.ts`, `domain/tuning/margin-action.ts`, `testing/tuning-kit.ts`, `testing/tuning-records.ts` and the tests that build records
- [ ] 2.2 Store contract: `insertDecision` writes the record and its trigger rows in one transaction and fails with `decision-exists` when a `(sessionId, triggerId)` is already recorded; `findDecisionsByTriggers(sessionId, ids)` returns the latest recorded decision of those ids and the decided ids; extend `testing/store-contract.ts` first; implement in `fakes/memory-store.ts`
- [ ] 2.3 Migration `202612240000_deciders_decision_triggers`: create `decider_decision_triggers` with the unique index, copy milestone rows (NULL kind copied as `gate`), drop the old index and columns; migration tests (*Stored milestone becomes a trigger*, NULL kind)
- [ ] 2.4 SQLite store: rows, parsing, `listDecisions` and `listTuningDecisions` load triggers in a fixed number of queries (*Decisions of a mode in one query*); `bun run typecheck` green

## 3. Batch policy, decision and tuning (decider-system-one)

Blocked by: 1, 2

- [ ] 3.1 Replace `RedecisionInput.milestone` by `triggers` in `domain/redecision.ts` (order fix round → subagent → flagged → empty batch `keep` "no trigger" → `ask`) and update `testing/service-kit.ts`, `server/decisions.test.ts` and the one caller in `packages/session-pool/src/server/milestones.ts` (milestone → one trigger with its Input text)
- [ ] 3.2 Batch decision in `server/effort-decision.ts` with a new `server/effort-dedupe.ts`: drop decided ids, return the latest record when none is left, single in-flight decision per session (sorted ids without a session), re-filter on a `decision-exists` conflict, record every trigger, pass triggers to `server/requests.ts`
- [ ] 3.3 Service tests for *Chat message asks*, *One call for a batch*, *Decided ids leave the batch*, *Dedupe on the milestone id*, *Dedupe on the trigger id*, *Trigger decision lowers the level*, *Effort named in a message is not an override*, *Failure keeps the level*, *Fix round five decides its triggers*, *Records keep mode, role and milestone kind*, *Records keep mode, role and trigger kinds*, *Trigger text and count are bounded* (recorded ids), and partial overlap `{a,b}` then `{b,c}`
- [ ] 3.4 Tuning tests on trigger records: *Chat decision counts as a trigger decision*, *Batch with a phase trigger starts a segment*, *Chat decision counts in the creation gap* (`server/tuning-overview.test.ts`); effort records without triggers are ignored by samples, pairs, flip-flops and cooldown

## 4. Trigger storage in the session pool

Blocked by: 1

- [ ] 4.1 Replace `Milestone` by the stored trigger (`{ kind: EffortTriggerKind; id }`) in `domain/values.ts` and the repository API (`store/records.ts`): `saveTrigger`, `decideTriggers`, `triggerOf`, `undecidedTriggers(sessionId)`, `pendingMilestone` (milestone kinds only); repository contract tests first (`testing/repository-contract.ts`); fake repository
- [ ] 4.2 Migration `202612240000_sessions_effort_triggers`: rename the table and the id column, keep rows and outcomes; SQLite repository and row parsing with the widened kinds; migration test
- [ ] 4.3 Rename the call sites (`server/enqueue.ts`, `server/milestones.ts`, `server/milestones.test.ts`, `server/delivery.ts`, `server/pool.ts`, `server/deps.ts`, `server/index.ts`, `testing/support.ts`, `src/index.ts`) with no behaviour change; `bun run typecheck` green

## 5. Batching at the step boundary (session-pool flow)

Blocked by: 3, 4

- [ ] 5.1 `enqueue(s, input, trigger?)` records any trigger kind; test *Trigger is recorded with the Input*
- [ ] 5.2 New `server/effort-ask.ts`: build the effort request from stored triggers, reading each Input's text through `deps.queue.get` (empty text when gone)
- [ ] 5.3 New `server/effort-batch.ts`, split into `onStepBoundary`, `claimBatch`, `decideBatch`, `applyBatch`: boundary on `tool-call` completed or failed and after `onTurnEnded` (`server/updates.ts`); claim covers only the decider call; apply re-enters the chain unless already applied; settle as kept for subagents and flagged models; drop after close
- [ ] 5.4 Milestone path (`server/milestones.ts`, `server/delivery.ts`): hold only milestone kinds; await a running claim's decision, apply it, then decide the milestone with the remaining undecided triggers; split `applyMilestone` into small helpers
- [ ] 5.5 Tests: *Chat trigger is delivered at once and decided at the step boundary*, *Triggers of one step make one request*, *Triggers during a running decision wait for the next boundary*, *Chat message never asks*, *Idle session decides at the first boundary of its turn*, *Failed batch keeps the effort*, *Subagent triggers are settled as kept*, *Repeated trigger id makes no request*, *Same effort sends nothing* (batch), *Milestone absorbs pending triggers*, milestone awaiting a running batch (no deadlock), two completes in one step, `message` is not a boundary, batch result after close dropped, Input gone gives empty text
- [ ] 5.6 Restart: test *Undecided trigger after a restart* in `server/recovery.test.ts`

## 6. Design note and gate

Blocked by: 5

- [ ] 6.1 Update `docs/design/workbench/20-agents.md` › *Effort changes inside a session (decided)* with the trigger list, the per-step batch and the trigger content
- [ ] 6.2 Run `bun run check`; no user journey is added because the change has no user-facing screen

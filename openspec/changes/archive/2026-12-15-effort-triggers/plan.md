# Effort Triggers Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (decider-system-one, session-pool, decider-tuning) and `design.md`.

**Goal:** A running main or Shaping session re-decides its effort on a fixed list of triggers (milestones plus chat, instruction, ci-failed, review-comment), batched once per step, with the triggers' content sent to the decider.

**Architecture:** `decider-system-one` owns the trigger vocabulary, the policy, the batch decision with dedupe per trigger id and the records (new `decider_decision_triggers` table). `session-pool` records a trigger with an Input, keeps the milestone hold (now absorbing pending triggers), and adds an effort batch that runs at each step boundary with only the decider call off the session's serial chain. Tuning code reads triggers instead of milestone fields.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite (`@livespec/store` module migrations), `bun:test`.

## Global Constraints

- `domain/` of `decider-system-one` stays pure (guard test): imports only `@livespec/contracts`, `@livespec/decider`, relative paths; no `Date.now()`, `Math.random()`, `Bun.`, `process.`.
- No change to `@livespec/contracts`; no new dependency.
- Trigger kinds exactly `phase`, `gate`, `answer`, `chat`, `instruction`, `ci-failed`, `review-comment`; milestones are the first three.
- Trigger text sent to a decider: at most 2000 characters each, at most the latest 20 per request; every id recorded.
- Every task ends with `bun run typecheck` and its package tests green before its commit. Lint strict; no new suppression. TDD: failing test first. Commits in English.
- Gate: `bun run check`.

## Review Focus

- Milestone arrives while a batch decision runs → the milestone awaits the decision promise (not the chain), applies it once, then decides itself; no deadlock, no double apply (Task 5 test "milestone awaits a running batch").
- Session closed or pool disposed while a batch decision runs → result dropped, no `setEffort`, no throw (Task 5 "batch result after close is dropped").
- Trigger whose Input is gone when the request is built → empty text, still decided and recorded (Task 5 "Input gone gives empty text").
- Old store rows: milestone with NULL kind, and pool milestones with outcomes → migrated and still deduped (Task 2 and Task 4 migration tests).
- Overlapping batches `{a,b}` then `{b,c}` for one session → `c` asked once, `b` never twice (Task 3 "partial overlap").

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EFFORT_TRIGGER_KINDS` | new | `readonly ["phase","gate","answer","chat","instruction","ci-failed","review-comment"]` | yes (package root) |
| `MILESTONE_KINDS` | new | `readonly ["phase","gate","answer"]` | yes |
| `EffortTriggerKind` | new | `(typeof EFFORT_TRIGGER_KINDS)[number]` | yes |
| `EffortTrigger` | new | `{ readonly kind: EffortTriggerKind; readonly id: string; readonly text: string }` | yes |
| `isMilestoneKind` | new | `(k: EffortTriggerKind) => boolean` | yes |
| `DeciderContext` | modified | adds `readonly triggers: readonly { readonly kind: EffortTriggerKind; readonly text: string }[]` | yes |
| `TRIGGER_TEXT_MAX_CHARS`, `BATCH_CONTEXT_MAX_TRIGGERS` | new | `2000`, `20` in `domain/context.ts` | no |
| System One effort wire state | modified | adds `triggers: { kind: string; text: string }[]` | yes (wire format) |
| `DecisionRecord` | modified | removes `milestoneId?`, `milestoneKind?`; adds `readonly triggers?: readonly { readonly kind: EffortTriggerKind; readonly id: string }[]` (effort records) | yes |
| `DeciderStore.insertDecision` | modified | same signature; record and trigger rows in one transaction; `decision-exists` when any `(sessionId, trigger id)` exists | no |
| `DeciderStore.findDecisionsByTriggers` | new (replaces `findDecisionByMilestone`) | `(sessionId: SessionId, ids: readonly string[]) => Promise<{ readonly latest?: DecisionRecord; readonly decided: ReadonlySet<string> }>` | no |
| `RedecisionInput` | modified | removes `milestone?`; adds `readonly triggers: readonly EffortTrigger[]` | yes (via `DecisionContext`) |
| Table `decider_decision_triggers` | new | `decision_id text not null, session_id text, trigger_id text not null, kind text not null, position integer not null`; unique `(session_id, trigger_id)` where `session_id is not null` | no |
| Migration `202612240000_deciders_decision_triggers` | new | create table; copy `milestone_id` rows with `coalesce(milestone_kind,'gate')`, position 0; drop index `decider_decisions_milestone`, then columns `milestone_id`, `milestone_kind` | no |
| `StoredTrigger` (session-pool) | new (replaces `StoredMilestone`) | `{ readonly inputId: InputId; readonly sessionId: SessionId; readonly trigger: { readonly kind: EffortTriggerKind; readonly id: string }; readonly outcome: TriggerOutcome \| null; readonly decisionId: string \| null; readonly decidedAt: Date \| null }` | yes |
| `TriggerOutcome` | renamed (`MilestoneOutcome`) | `"changed" \| "kept" \| "failed"` (`failed` = agent refused `setEffort`; a failed decision stores `kept`) | yes |
| `SessionRepository` trigger methods | modified | `saveTrigger({ inputId, sessionId, trigger })`, `decideTriggers(inputIds: readonly InputId[], outcome: TriggerOutcome, at: Date, decisionId: string \| null)`, `triggerOf(inputId)`, `undecidedTriggers(sessionId): Promise<readonly StoredTrigger[]>` (non-milestone, outcome null, enqueue order), `pendingMilestone(sessionId)` (milestone kinds only) | yes |
| `SessionPool.enqueue` | modified | `enqueue(s, input, trigger?: { kind: EffortTriggerKind; id: string })` | yes |
| `LiveSession.effortBatch` | new | `{ readonly decision: Promise<BatchOutcome>; applied: boolean } \| undefined` | no |
| Table `session_effort_triggers` | renamed | from `session_milestones`, column `milestone_id` → `trigger_id`; migration `202612240000_sessions_effort_triggers` | no |

---

## Task 1: Trigger vocabulary and context — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `packages/decider-system-one/src/domain/triggers.ts`, `triggers.test.ts`
- Modify: `packages/decider-system-one/src/domain/context.ts`, `context.test.ts`, `domain/wire.ts`, `wire.test.ts`, `server/requests.ts`, `packages/decider-system-one/src/index.ts`

**Interfaces:** Produces `EffortTrigger`, `EffortTriggerKind`, `EFFORT_TRIGGER_KINDS`, `MILESTONE_KINDS`, `isMilestoneKind`, `DeciderContext.triggers`.

- [ ] **Step 1:** `triggers.test.ts`: the kinds list equals the seven kinds in order; `isMilestoneKind` true only for `phase`, `gate`, `answer`.
- [ ] **Step 2:** `context.test.ts`: round-trip with triggers; 5000-char text → 2000; 25 triggers → latest 20 in order; `triggers` not an array, an unknown kind or a non-string text → `[]` with target mix and risk kept; no `triggers` key → `[]`.
- [ ] **Step 3:** `wire.test.ts`: "Effort request carries the batch" (state `triggers` = `[{kind:"chat",text:"this turned out to be a security fix"},{kind:"ci-failed",text:"unit tests failed on main"}]`); "session state carries no triggers".
- [ ] **Step 4:** Run `bun test packages/decider-system-one/src/domain` → FAIL.
- [ ] **Step 5:** Implement `triggers.ts`, context bounding at encode and total decode, `effortWire` state `triggers`; `requests.ts` passes `triggers: []`; export from `src/index.ts`.
- [ ] **Step 6:** `bun run typecheck` and the domain tests → PASS; commit `feat(decider): effort trigger vocabulary and context`.

---

## Task 2: Decision trigger records and storage — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Modify: `packages/decider-system-one/src/domain/records.ts`, `server/ports.ts`, `server/effort-record.ts`, `server/effort-decision.ts`, `domain/tuning/samples.ts`, `domain/tuning/creation.ts`, `domain/tuning/margin.ts`, `domain/tuning/margin-action.ts`, `testing/store-contract.ts`, `testing/tuning-kit.ts`, `fakes/memory-store.ts`, `store/migrations.ts`, `store/migrations.test.ts`, `store/schema.ts`, `store/rows.ts`, `store/parse-stored.ts`, `store/sqlite-store.ts`, `store/sqlite-store.test.ts`, `testing/tuning-records.ts`, `server/decisions.test.ts` (record fields only), `server/effort-decision.test.ts` (store lookup only), `domain/tuning/samples.test.ts`, `domain/tuning/margin.test.ts`, `domain/tuning/creation.test.ts`

**Interfaces:** Consumes `EffortTriggerKind`. Produces `DecisionRecord.triggers`, `findDecisionsByTriggers`, the `decision-exists` rule.

- [ ] **Step 1:** Store contract tests: "an effort record with two triggers round trips in trigger order"; "a second record reusing one trigger id of the session is decision-exists and stores nothing"; "the same trigger id in two sessions is allowed"; "findDecisionsByTriggers returns the latest decision and the decided ids"; "unknown ids give no latest and an empty set"; counting test of `listTuningDecisions` with triggers on effort records. Replace milestone-based tests.
- [ ] **Step 2:** Migration tests: seed at the previous migration an effort record `gate`/`m-1` and one with `milestone_id` `m-0` and NULL kind; migrate; expect trigger rows `(gate, m-1, 0)` and `(gate, m-0, 0)`, no `milestone_id`/`milestone_kind` columns, index `decider_decisions_milestone` gone; `findDecisionsByTriggers(session, ["m-1"])` returns the record (*Stored milestone becomes a trigger*).
- [ ] **Step 3:** Run `bun test packages/decider-system-one/src/store packages/decider-system-one/src/fakes` → FAIL.
- [ ] **Step 4:** Change `DecisionRecord`; update readers and writers mechanically with today's behaviour: `effort-record.ts` writes `triggers: [{kind, id}]` from the milestone, `effort-decision.ts` looks up through `findDecisionsByTriggers(session, [milestone.id]).latest`, tuning files test `triggers?.some(t => t.kind === "phase")` and `(r.triggers?.length ?? 0) > 0` where they read milestone fields or count effort records (`samples.ts`, `creation.ts`, `margin.ts`, `margin-action.ts` `milestoneTimes`).
- [ ] **Step 5:** Memory store with all-or-nothing insert; migration `202612240000_deciders_decision_triggers`; SQLite insert of record and triggers in one transaction, unique violation → `decision-exists`; `listDecisions` and `listTuningDecisions` load triggers with one extra `where decision_id in (…)` query each.
- [ ] **Step 6:** `bun run typecheck`, `bun test packages/decider-system-one` → PASS; commit `feat(decider): store effort decision triggers`.

---

## Task 3: Batch policy, decision and tuning — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `packages/decider-system-one/src/server/effort-dedupe.ts`, `effort-dedupe.test.ts`
- Modify: `domain/redecision.ts`, `redecision.test.ts`, `server/types.ts`, `testing/service-kit.ts` (context `milestone` → `triggers`), `server/decisions.test.ts` (context), `server/effort-decision.ts`, `effort-decision.test.ts`, `server/effort-record.ts`, `server/requests.ts`, `domain/tuning/samples.test.ts`, `server/tuning-overview.test.ts`, `domain/tuning/margin.test.ts`, `packages/session-pool/src/server/milestones.ts`

**Interfaces:** Consumes `findDecisionsByTriggers`, `DecisionRecord.triggers`. Produces `RedecisionInput.triggers`; `decideEffort(req, ctx)` (signature unchanged) deciding a batch.

- [ ] **Step 1:** `redecision.test.ts`: "main and shaping ask on each trigger kind" (seven kinds), "empty batch keeps" (reason `no trigger`); subagent, flagged and fix-round cases kept.
- [ ] **Step 2:** `effort-dedupe.test.ts`: `pendingTriggers(decided, triggers)` keeps order and drops decided ids; `inFlightKey(ctx)` is the session id, or the sorted ids joined when there is no session.
- [ ] **Step 3:** `effort-decision.test.ts`: "Chat message asks"; "One call for a batch" (three triggers, record in order); "Decided ids leave the batch"; "Dedupe on the milestone id"; "Dedupe on the trigger id"; "partial overlap: {a,b} then {b,c} concurrently → two calls, b recorded once, c in the second"; "Trigger decision lowers the level" (`high`, score 0.85, margin 0.1, `standard` → `medium`); "Effort named in a message is not an override"; "Failure keeps the level" (batch, then each id alone returns the record); "Fix round five decides its triggers"; "Trigger text and count are bounded" (request 20, record 25 ids); "Records keep mode, role and milestone kind"; "Records keep mode, role and trigger kinds"; "request context carries the batch triggers".
- [ ] **Step 4:** Tuning tests: `samples.test.ts` "Chat decision counts as a trigger decision" (0.2 → `chat` 1.1 → sample 1.1), "Batch with a phase trigger starts a segment" (0.9 then `phase`+`chat` 1.6 → 0.9 and 1.6); `tuning-overview.test.ts` "Chat decision counts in the creation gap" (0.4 → 1.4 → gap 1.0 for `main`); `margin.test.ts` "an effort record without triggers is ignored".
- [ ] **Step 5:** Run → FAIL (Steps 1–3; Step 4 tests are characterization and may pass once the fixtures use triggers).
- [ ] **Step 6:** Implement `RedecisionInput.triggers` and `decideRedecision`; `effort-dedupe.ts`; rewrite `effort-decision.ts` as a composition of `policyOutcome`, `recordedOutcome`, `askBatch`, `commitBatch`, with one in-flight decision per key (a second caller awaits it, then re-filters) and a `decision-exists` conflict re-filtering; `effort-record.ts` writes all triggers; `requests.ts` passes `ctx.triggers` for effort requests.
- [ ] **Step 7:** Update `session-pool/src/server/milestones.ts` to pass `triggers: [{ kind, id, text: input.text }]`.
- [ ] **Step 8:** `bun run typecheck`, `bun test packages/decider-system-one packages/session-pool/src/server/milestones.test.ts` → PASS; commit `feat(decider): batch effort decisions per trigger set`.

---

## Task 4: Trigger storage in the session pool — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `packages/session-pool/src/domain/values.ts`, `store/records.ts`, `store/schema.ts`, `store/rows.ts`, `store/session-repository.ts`, `store/migrations.ts`, `store/migrations.test.ts`, `store/session-repository.test.ts`, `store/index.ts`, `fakes/session-repository.ts`, `testing/repository-contract.ts`, `testing/support.ts`, `server/enqueue.ts`, `server/milestones.ts`, `server/milestones.test.ts` (repository names only), `server/delivery.ts`, `server/pool.ts`, `server/deps.ts`, `server/index.ts` (re-exports renamed), `domain/milestone.test.ts`, `src/index.ts`

**Interfaces:** Consumes `EffortTriggerKind`, `isMilestoneKind` (package root). Produces `StoredTrigger`, `TriggerOutcome`, the repository trigger methods, `enqueue(s, input, trigger?)`.

- [ ] **Step 1:** Repository contract tests: "a chat trigger is stored with no outcome"; "undecidedTriggers lists non-milestone undecided triggers in enqueue order"; "decideTriggers sets outcome, decision id and instant on every listed input"; "pendingMilestone ignores non-milestone kinds".
- [ ] **Step 2:** Migration test: a `session_milestones` row `(phase, m-1, kept, d-1)` becomes a `session_effort_triggers` row with `trigger_id` `m-1` and the same kind, outcome and decision id.
- [ ] **Step 3:** Run `bun test packages/session-pool/src/store packages/session-pool/src/fakes` → FAIL.
- [ ] **Step 4:** Implement types, fake, migration `202612240000_sessions_effort_triggers` (`alter table session_milestones rename to session_effort_triggers`, `rename column milestone_id to trigger_id`, rename the session index), SQLite repository and row parsing with `EFFORT_TRIGGER_KINDS`.
- [ ] **Step 5:** Rename call sites with no behaviour change (`firstOpenMilestone` uses `triggerOf` and skips non-milestone kinds).
- [ ] **Step 6:** `bun run typecheck`, `bun test packages/session-pool` → PASS; commit `feat(session-pool): store effort triggers with Inputs`.

---

## Task 5: Batching at the step boundary — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5, 5.6
**Difficulty:** Very Hard
**Blocked by:** Task 3, Task 4

**Files:**
- Create: `packages/session-pool/src/server/effort-ask.ts`, `server/effort-batch.ts`, `server/effort-batch.test.ts`
- Modify: `server/milestones.ts`, `server/milestones.test.ts`, `server/delivery.ts`, `server/updates.ts`, `server/live-sessions.ts`, `server/recovery.test.ts`, `server/inputs.test.ts`, `server/deps.ts` (queue `get`), `testing/support.ts`, `testing/testbed.ts`

**Interfaces:** Consumes `StoredTrigger` methods, `decideEffort` with `ctx.triggers`, `deps.queue.get(inputId)`. Produces `onStepBoundary(core, rec): void`, `askEffort(core, rec, triggers: readonly StoredTrigger[], current, model): Promise<Asked>` (`Asked` as today), `LiveSession.effortBatch`.

- [ ] **Step 1:** `inputs.test.ts` "Trigger is recorded with the Input" (`instruction` with `chat` `chat:m-1` → stored, no outcome).
- [ ] **Step 2:** `effort-batch.test.ts`, driving boundaries with `bed.port.emit(id, { kind: "tool-call", name: "t", status: "completed" })`:
  - "Chat trigger is delivered at once and decided at the step boundary" (delivered before any effort request; one request after the tool call; `setEffort` `high`; no interrupt)
  - "Triggers of one step make one request" (three triggers, one request with three)
  - "Triggers during a running decision wait for the next boundary" (stalled decider; second boundary makes no request; after release, next boundary asks only `ci-failed`)
  - "Chat message never asks"; "a `message` update is not a boundary"; "two completes in one step make one request"; "turn-ended while a batch runs makes no second request"
  - "Idle session decides at the first boundary of its turn"
  - "Failed batch keeps the effort" (stored `kept`, later boundary asks nothing)
  - "Subagent triggers are settled as kept" and the same for a flagged model
  - "Repeated trigger id makes no request" (second `rc-1` stored with the first record id)
  - "Same effort sends nothing" (batch)
  - "batch result after close is dropped"; "Input gone gives empty text"
- [ ] **Step 3:** `milestones.test.ts`: "Milestone absorbs pending triggers" (one request with `phase` and `chat`, both with the record id); "milestone awaits a running batch" (stalled batch decision; milestone enqueued and turn ends; release; batch applied once, then milestone decided, then milestone delivered).
- [ ] **Step 4:** `recovery.test.ts` "Undecided trigger after a restart".
- [ ] **Step 5:** Run `bun test packages/session-pool/src/server` → FAIL.
- [ ] **Step 6:** `effort-ask.ts`: request from stored triggers, text via `deps.queue.get` (empty on error), request id `session:<id>:milestone:<milestone id>` when the batch holds a milestone (unchanged), otherwise `session:<id>:effort:<sorted ids>` (no reader keys on the request id; only `milestones.ts` builds it); `milestones.ts` uses it.
- [ ] **Step 7:** `effort-batch.ts`: `onStepBoundary` (eligible? no claim? undecided triggers?) → `claimBatch` (sets `live.effortBatch` with the decider promise only) → continuation `applyBatch` on `core.serial.run` (skip when `applied` or session not live; send if level differs, `repo.setEffort`, `appendEffort`, `decideTriggers`; clear claim); not eligible → `decideTriggers(…, "kept")`. Wire in `updates.ts` for `tool-call` completed/failed and after `onTurnEnded`.
- [ ] **Step 8:** Milestone path: `firstOpenMilestone` holds milestone kinds only; `applyMilestone` split into `awaitRunningBatch` (await `claim.decision`, apply inline, mark `applied`), `decideMilestone` (milestone + `undecidedTriggers`), `sendEffort`, `settleTriggers`.
- [ ] **Step 9:** `bun run typecheck`, `bun test packages/session-pool` → PASS; commit `feat(session-pool): decide effort triggers at step boundaries`.

---

## Task 6: Design note and gate — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Easy
**Blocked by:** Task 5

**Files:**
- Modify: `docs/design/workbench/20-agents.md`

- [ ] **Step 1:** Rewrite *Effort changes inside a session (decided)*: trigger list, one decision per step at the step boundary, trigger content sent, milestones held, lowering under `lowerMargin`, no chat override.
- [ ] **Step 2:** `bun run check` → every step passes. Commit `docs(design): effort triggers`.

---

## Scenario → test

**decider-system-one**
- Offered efforts end at xhigh → existing `server/decisions.test.ts` "offered efforts end at xhigh and context carries the target mix and risk"
- Candidates pass through unchanged → existing `decisions.test.ts` "candidates pass through unchanged and in order"
- Three questions are asked → existing `domain/wire.test.ts` "three questions are asked"
- Probabilities are read from the answer → existing `wire.test.ts` "probabilities are read from the answer"
- Effort request carries the batch → `wire.test.ts` (Task 1), `effort-decision.test.ts` "request context carries the batch triggers" (Task 3)
- Trigger text and count are bounded → `context.test.ts` (Task 1), `effort-decision.test.ts` (Task 3, recorded ids)
- Milestone of a main session → `redecision.test.ts` "main and shaping ask on each trigger kind" (Task 3)
- Chat message asks → `effort-decision.test.ts` (Task 3)
- Chat message never asks → `redecision.test.ts` "empty batch keeps" (Task 3)
- Input without a trigger never asks → `redecision.test.ts` "empty batch keeps" (Task 3)
- Flagged model keeps its level → `redecision.test.ts` "flagged model keeps"
- Subagent keeps its level → `redecision.test.ts` "subagent keeps"
- One call for a batch → `effort-decision.test.ts` (Task 3)
- Dedupe on the milestone id → `effort-decision.test.ts` (Task 3)
- Dedupe on the trigger id → `effort-decision.test.ts` (Task 3)
- Decided ids leave the batch → `effort-decision.test.ts` (Task 3)
- Trigger decision lowers the level → `effort-decision.test.ts` (Task 3)
- Effort named in a message is not an override → `effort-decision.test.ts` (Task 3)
- Same level is a no-op → existing `effort-decision.test.ts` "score, level, margin and no-op are recorded"
- Fix round five is max → existing `effort-decision.test.ts` "fix round 5 records entry rules and makes no call"
- Fix round five decides its triggers → `effort-decision.test.ts` (Task 3)
- Fix round five on a model without max → existing "fix round 5 on a model without max uses its highest level"
- Failure keeps the level → `effort-decision.test.ts` (Task 3)
- Decision recorded and published → existing `decision-events.test.ts`
- Rules decision is published → existing `decision-events.test.ts`
- Effort record keeps the data for tuning → existing `effort-decision.test.ts` "score, level, margin and no-op are recorded"
- Records keep mode, role and milestone kind → `effort-decision.test.ts` (Task 3)
- Records keep mode, role and trigger kinds → `effort-decision.test.ts` (Task 3)
- Stored milestone becomes a trigger → `store/migrations.test.ts` (Task 2)
- Decisions of a mode in one query → `store/sqlite-store.test.ts` "three queries regardless of rows" (Task 2)
- Failing bus does not fail the decision → existing `decision-events.test.ts`
- Event without a tier move → existing `decision-events.test.ts`

**session-pool**
- Input reaches a running session at its next step → existing `server/inputs.test.ts`
- Trigger is recorded with the Input → `inputs.test.ts` (Task 5)
- Milestone waits for the turn boundary → `milestones.test.ts`
- Flagged model is never changed → `milestones.test.ts`
- Chat message never asks → `milestones.test.ts`, `effort-batch.test.ts`
- Chat trigger is delivered at once and decided at the step boundary → `effort-batch.test.ts`
- Triggers of one step make one request → `effort-batch.test.ts`
- Triggers during a running decision wait for the next boundary → `effort-batch.test.ts`
- Milestone absorbs pending triggers → `milestones.test.ts`
- Idle session decides at the first boundary of its turn → `effort-batch.test.ts`
- Failed batch keeps the effort → `effort-batch.test.ts`
- Subagent triggers are settled as kept → `effort-batch.test.ts`
- Repeated trigger id makes no request → `effort-batch.test.ts`
- Undecided trigger after a restart → `recovery.test.ts`
- Same effort sends nothing → `milestones.test.ts` (milestone), `effort-batch.test.ts` (batch)
- Cache loss is measured → `milestones.test.ts`

**decider-tuning**
- Only stored parameters change → existing `domain/tuning/step.test.ts`
- Reviewer decisions enter, Rules decisions never enter, Answer without probabilities never enters, Tier down keeps Jev's score, Rules after an empty tier, Modes are not mixed, Window keeps the latest samples → existing `samples.test.ts` (fixtures with triggers)
- Subagent gives its creation score → `samples.test.ts`
- First milestone replaces the creation score → `samples.test.ts`
- One sample per phase segment → `samples.test.ts`
- Chat decision counts as a trigger decision → `samples.test.ts` (Task 3)
- Batch with a phase trigger starts a segment → `samples.test.ts` (Task 3)
- Kept level gives no sample → `samples.test.ts`
- Lowering applied after the guard holds, Quality blocks a lowering, Too few units blocks a lowering → existing `guard.test.ts`
- Flip-flops raise the margin, Margin cap → `margin.test.ts`
- No improvement reverts → existing `revert.test.ts`
- Overview of a mode → existing `server/tuning-overview.test.ts`
- Chat decision counts in the creation gap → `tuning-overview.test.ts` (Task 3)

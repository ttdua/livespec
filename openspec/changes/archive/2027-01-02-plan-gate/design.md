## Context

`brainstorm.md` holds the agreed behaviour. This document says how it is built. Facts that shape it:

- The store has one connection. A read through the outer `db` inside a transaction deadlocks, so a check inside a transaction needs readers bound to it.
- `AnswerUnits` opens the transaction of an answer and hands over such readers (#456). `UnitRequests` and `ChangeUnits` do the same for units and changes.
- A plan write commits first and starts its base runs afterwards. A run with a known result is reused without an event.
- An approval without edits moves neither the change nor the plan, so no optimistic version reveals it to a plan write that runs at the same time.
- `units` may not import `requests`, `changes` or `repo-git`; `requests` may not import `units`.
- An `instruction` ends the wait after an interrupt; a `signal` does not.

## Goals / Non-Goals

**Goals:** each rule in the package that owns it; every check that protects an approval runs where the write is stored; every message is stored with its cause.

**Non-Goals:** see `brainstorm.md`. The review-round cap accepts any Stuck request of the change in the same way as the iterations cap did. That rule belongs to #460.

## Decisions

### D1. Versions are numbered in one place
A pure function `numberChanges(before, decision)` compares each written unit with the stored one and raises `Unit.version` when the contract, classification or dropped state differs. It raises `UnitPlan.revision`, and sets `revisedAt`, when a unit's version rises, the order changes or the base moves. `run-command.ts` calls it once before every save, so no decide function can forget it. `UnitPlan.version` stays the optimistic lock.

*Alternative:* the plan's `version` as its reference. Rejected: a lock or the end of a stuck episode would make an open gate stale.

### D2. One migration
`202701110000_units_versions_and_base_report` adds `unit.version` and `unit_plan.revision`, both filled with the plan's version, `unit_plan.revised_at` filled with 0, and the table `unit_base_report`. A stored reference to a unit names a plan version, which is never higher than the filled value.

### D3. A plan write is guarded in its transaction
`UnitRequests.transact` hands its work a third argument, `PlanGuard.state(changeId)`, which answers `writable`, `approved` or `left-plan` from the change and its gates in the same transaction. `writePlan` also asks before the decider runs, to save the calls.

The other direction: `nextPhase` reads the plan's revision before its exit checks and again in its transaction. When they differ it refuses with the issue `plan-changed`. This matters with `on-escalation`, where no approval closes the plan.

### D4. The approval of a plan is prepared, decided, then applied
`AnswerChecks` gains `plans.prepare(query)`, used only for an approval of a Plan gate. It answers either a refusal or `{ changes, apply(at) }`. `decideAnswer` stays pure: it gets the refusal or the lines to add to the Input. After a positive decision the command calls `apply(at)` in the same transaction, with the time of the answer, so that the view can tell an edit of the approval from a later one.

`units` exports `preparePlanApprovalInUnit`. The composition builds its readers on the transaction: changes and packs repositories, `livingInUnit`, `previewInUnit`, `verifyRunsInUnit`.

The edits travel in the existing `proposal` field of an answer. `requests` passes them on as `unknown`.

*Alternative:* extend `DefineGateConditions`. Rejected: it only reads, and the edits need a write and a text.

### D5. `classify` is removed
Edits of a classification reach the plan only with an approval. Nothing in production calls the service method, and keeping it would leave a second way to change a plan.

### D6. Rules shared with the browser have a storage-free entry
`@livespec/units/edits` exports the type of an edit, its parser, the texts of edits as comments and the tags inferred from files. The form uses them for its choices, the server for its checks.

### D7. The report after the base runs
`unit_base_report` holds, per change, a counter `seq` and a state.

| Step | State |
|---|---|
| a plan write, or a retry of runs by `preparePlanGate`, with its own transaction | `seq + 1`, `starting` |
| every run was asked to start | `waiting` |
| the command finds no run going and moves `waiting` to `done` itself | the answer holds all results, no message |
| `verify.finished` finds no run going and moves `waiting` to `done`, storing the effect `units.base-runs` in the same transaction | one message |

"No run going" looks only at the runs of the current plan: its units, base and commands. Each move compares `seq` with the one read before the list, so a check for an older plan changes nothing. When the list cannot be read in the command, whose report is `waiting` by then, it stores `units.resume` and answers that a message follows.

Only one side can make the last move, so the command knows for certain whether a message follows. An event before `waiting` is ignored, so a fast first run cannot end the wait. After the runner's recovery at app start, every `starting` or `waiting` report without a running run is ended with a message. A failed check is left to the existing `units.resume` effect, which then also checks every `waiting` report, before it looks for request answers. It leaves `starting` alone, because the command may still be starting runs; only the step at app start ends such a report. The handler sends nothing when `seq` has moved on or the change left `plan`.

*Alternative:* store the report with the run, in `repo-git`. Rejected: the runner does not know which runs belong to a plan.

### D8. Messages of `changes`
An `Effect` of a command can hold outbox effects, stored with its writes. `changes.message` has two causes:

- **Resume:** key `change:<id>:resumed:<version>`, sent unless the change is paused again.
- **Dependencies:** `recordMerge` looks at the started dependents that recorded a `dependency-wait` in their current phase iteration and have no other unmerged dependency. Key `change:<id>:unblocked:<merged id>:<phase id>:<iteration>`.

`nextPhase` reads the unmerged dependencies again in its transaction. Otherwise a merge between its read and its refusal would see no wait, and the refused agent would wait for ever.

The message of a Resume is an `instruction`: the user asked for it, so it may end a wait after an interrupt. The other two are `signal`s, which start an idle session but leave an interrupted one alone.

### D9. Gates are withdrawn by the move
`BoundGates.withdrawOpen(changeId, reason)` withdraws every open gate of the change. `nextPhase` and a moved return call it in their transaction. A gate belongs to the current phase, so after a move each open one is out of date. This also cleans up gates left open by earlier versions.

A gate can be stored just after the change moved away. `gate.ts` reads the change again after it opened or revised a gate and withdraws it when the phase differs. A move that commits later withdraws it itself. Only a stop between the two steps leaves one. The approval of such a Plan gate is refused, because `prepare` checks the phase and iteration; that of a Define gate has no effect, because it belongs to an earlier iteration.

### D10. The Stuck request of the iterations cap is looked up, not given
`StuckRequests.latest({ changeId, iterations })` answers the newest request of the cap with its answer. Its keys are `stuck:<change>:<iterations>`, then `…:2`, `…:3` after a `stop`.

| Newest request | Return without an id | Return with its id | Return with another id |
|---|---|---|---|
| none | raises one | – | `stuck-not-allowing` |
| open | `stuck-raised`, same id | `stuck-not-allowing` | `stuck-not-allowing` |
| `continue` | moves | moves | `stuck-not-allowing` |
| `stop` or withdrawn | raises the next one | `stuck-not-allowing` | `stuck-not-allowing` |

`raise` says whether the request existed, is the first or was asked again. A `stuck-raised` row is stored when the episode has none yet or the request was asked again. This is decided in the transaction, so an answer stored meanwhile is seen, and a row without a request still gets its request without a second row.

A move that used a `continue` records the id of that request, also when the call did not name it. The iteration count behind the key then moves on, so the answer allows one return.

### D11. Escalation follows from the plan
`GateStatus.escalated` is true when a Plan gate was requested or `UnitsService.planReview` names a reason. It is read each time, never stored. The phase's named checks reach `units` through `ChangeInfo.phase.checks`. Size limits escalate only when the phase names `size-limits`.

### D12. Details of a failed call
`ToolCallResult` `failed` gains optional `details`. The text keeps its first line, and the details follow as JSON on a second one. `next_phase`, `write_plan` and `request_gate` give them; the other tools keep folding issues into the message. The MCP server and the orchestrator bridge share one function for this text.

### D13. The plan as a reference
`document/unit-plan:<change id>` resolves like the other drafts, at the plan's revision, with the units as text. `request_gate` cites the change, the plan and every unit, in this order, before the agent's references. `gate.ts` is split into `define-gate.ts`, `plan-gate.ts` and the shared assembly of the evidence.

### D14. The view
`features/plan-gate` follows `features/define-gate`: `getPlanGate(id)` is one query that reads the plan between two reads of the content version. The view reports the changed edits as `proposal`, and for Request changes as comments on `unit/<unit id>`. A failing check blocks the approval and is listed with its reason. The states of the base runs are part of the dialog's live version, not of the content version: a run that ends offers a Reload and makes no answer stale. The view builds that part of its version from the very plan it shows. A run that ends while the view reads therefore gives it an older version, and it reads again. Edits for units that are gone are dropped.

A closed gate shows the newest plan. An answered one says so when `revisedAt` is later than the answer, a withdrawn one when the plan is no longer the one it cites.

## Risks / Trade-offs

- [`write_plan` asks the decider once per unit without a build mode, one after the other, and pi's MCP client gives up after 60 s] → at most 30 units per call; a decider entry has its own timeout, and a repeated call keeps ids and results.
- [The approval's transaction reads more] → local reads of one change; the living docs are the largest part and were read there already.
- [A command that cannot run is started again by each `request_gate`] → the answer and the message name the reason, so the agent corrects the command.
- [A gate is asked too often because of SQL files] → accepted in the brainstorm, decision 12.
- [Migrated stored references to units may show `changed`] → they did so before; only the chip is affected, not the answer.

## Migration Plan

The migration runs at start and only adds; the new columns have defaults. An older binary still works on the new database, but does not raise the new versions. After such a rollback, restore the backup from before the update before updating again.

## Open Questions

None.

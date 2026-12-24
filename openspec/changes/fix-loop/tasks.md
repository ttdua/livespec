## 1. Round number in the decider

Blocked by: none

- [x] 1.1 `fixLoopStep`: round 1 new, 2–3 resume, 4 fresh, 5 and above resume the round-4 session; no `stuck` step
- [x] 1.2 Retry threshold at fix round 2 in work profile, effort, build mode and work brief; the build mode advisor passes 1
- [x] 1.3 Persona `performance` in the decider types, the contracts port and the stored session brief
- [x] 1.4 Fix round words of the System One wire

## 2. Merge base and diff size in git

Blocked by: none

- [x] 2.1 `GitPort.mergeBase` and `GitPort.diffStat` with contract tests and the in-memory fake
- [x] 2.2 The git CLI adapter passes them

## 3. Cancelled review rounds

Blocked by: none

- [x] 3.1 Round state `cancelled` in the domain, store rows and both repositories
- [x] 3.2 `cancelRound` command
- [x] 3.3 Cap, clean check, gate and unit adapters leave cancelled rounds out and keep their findings

## 4. Finish corrections in units

Blocked by: none

- [x] 4.1 A finish of a changed contract is refused with `unit-changed`
- [x] 4.2 A cancelled start or finish is refused with `cancelled` and records nothing
- [x] 4.3 A finish may repeat without a commit after an environment failure in the change worktree

## 5. Session launch facts

Blocked by: 1

- [x] 5.1 Session id, unit, attempt, tried models and pin: request, record, migration, repositories, recovery successor
- [x] 5.2 Attempt history and round-4 candidates in the session decision
- [x] 5.3 Pinned launch
- [x] 5.4 Unit on usage records

## 6. Session lifecycle for the fix loop

Blocked by: 5

- [x] 6.1 `rest` and `reattach` with the state `resting`
- [x] 6.2 `setFixRoundEffort`
- [x] 6.3 `onTurnEnded`, `onLaunchBlocked`, `isQuiet` and `recovered`
- [x] 6.4 End reason `interrupted`; continuing a turn cut by a restart
- [x] 6.5 `eligibleModels` in the model pools; round 4, pins and the `no-model` report use it and wait for busy models

## 7. Fix loop package: rules and store

Blocked by: 1

- [x] 7.1 Package `@livespec/fix-loop` with entries, guard and entry tests
- [x] 7.2 Domain: build states, session choice, finish decision, stops, report validation, review range
- [x] 7.3 Store: migration, rows, repository
- [x] 7.4 Ports and their fakes
- [x] 7.5 Task and message texts

## 8. Building units

Blocked by: 7

- [x] 8.1 Driver: one step at a time per key, retries, gate at start
- [x] 8.2 Starting a round and choosing its session
- [x] 8.3 Reports, questions, notes and reminders
- [x] 8.4 Finishing a round and continuing
- [x] 8.5 Stops, halts and messages to the main agent
- [x] 8.6 Continuing builds after a restart; attempts read; tracing

## 9. Dispatching reviews

Blocked by: 8

- [x] 9.1 Dispatching a reviewer with its range and task
- [x] 9.2 Dispatching a verifier
- [x] 9.3 End, reminder, cancel and stop of a dispatch
- [x] 9.4 Continuing dispatches after a restart

## 10. Wiring and documentation

Blocked by: 2, 3, 4, 6, 9

- [x] 10.1 Adapters of every port
- [x] 10.2 Binding, migrations, effect handlers, start steps and disposal
- [x] 10.3 App tests: green unit, five rounds, restarts, review
- [x] 10.4 Round table of `docs/design/workbench/01-workflow.md` and `20-agents.md`
- [x] 10.5 `task check` passes

## 11. Corrections after the first verification

Blocked by: 10

- [x] 11.1 Review ranges stay inside one phase
- [x] 11.2 Tests of the question without a main session, the whole-change prompt and the highest offered effort
- [x] 11.3 Remove the unused `reviewByRound`

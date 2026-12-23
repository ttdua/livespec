# decider-timeline-agent-summary Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** An effort re-decision sees the agent's latest turns as counts: state, finished and failed tool calls.

**Architecture:** The session pool folds the session's updates into one stored record per turn, through pure functions and a thin recorder on the serial chain. The effort request sends the latest turns as `turn` events, which the existing timeline merge carries to the decider.

**Tech Stack:** TypeScript, Bun test runner, Kysely on SQLite. No new dependency.

Tasks 1 to 3 are done and merged on this branch; they also built an excerpt of the agent's text, which the owner dropped on 2026-12-23. Task 4 removes it.

## Global Constraints

- Code, comments and commits in English. Production code has doc comments only and no lint suppression.
- Bounds: 5 turns, 20 timeline events, 2 seconds for the context reads.
- `packages/session-pool/src/domain` imports only `@livespec/contracts` and other domain files, and reads no clock.
- Logs carry only the session id and `errorName(error)`.
- `BASE` is `f05b3552`, the commit the worktree branch started from.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `TurnState` | new | `"running" \| "completed" \| "interrupted" \| "failed"`, from `@livespec/contracts` | yes |
| `TimelineEvent` | modified | gains `{ readonly type: "turn"; readonly state: TurnState; readonly toolCalls: number; readonly failedToolCalls: number }` | yes |
| `TIMELINE_MAX_TURNS` | new | `5`, from `@livespec/contracts` | yes |
| System One effort request | modified | `state.timeline.events` may hold `turn` events | yes |
| `TurnRecord` | new | `{ readonly seq: number; readonly state: TurnState; readonly toolCalls: number; readonly failedToolCalls: number; readonly at: Date }`, `domain/turn-record.ts`, type exported from `@livespec/session-pool/server` | yes |
| `session_turns` | new | `session_id text`, `seq integer`, `state text`, `tool_calls integer`, `failed_tool_calls integer`, `at text`, all `not null`; primary key `(session_id, seq)`; migration `202701030000_sessions_turns`, edited in place because it was never pushed; a local data directory that ran the earlier version must be deleted | no |
| `SessionRepository` | modified | gains `saveTurn(id, turn): Promise<void>`, `lastTurn(id): Promise<TurnRecord \| undefined>`, `latestTurns(id, limit): Promise<readonly TurnRecord[]>` (turns with a finished tool call, ascending `seq`), `interruptRunningTurns(id): Promise<void>` | yes |
| `startTurn` | new | `(seq: number, at: Date) => TurnRecord`, `domain/turn.ts` | no |
| `advanceTurn` | new | `(turn: TurnRecord, u: SessionUpdate, at: Date) => TurnRecord`; the same object when nothing to store changed | no |
| `recordTurn`, `interruptLeftTurns` | new | `(core, id, u) => Promise<void>`, `(core, id) => Promise<void>`; never reject | no |
| `LiveSession.openTurn` | new | `TurnRecord \| undefined` | no |

---

## Task 1: Turn events in the contract — implements 1

**Covers:** 1.1
**Difficulty:** Easy
**Blocked by:** none
**Files:** `packages/contracts/src/ports/decider/port.ts` and its test

- [x] Done in `7d8366ba`.

---

## Task 2: Turn records in the session store — implements 2

**Covers:** 2.1
**Difficulty:** Normal
**Blocked by:** none
**Files:** `packages/session-pool/src/{domain/turn-record.ts,store/*}`, `packages/session-pool/tests/{fakes,store,testing}/*`

- [x] Done in `d24f29c5`.

---

## Task 3: Turns are recorded and sent — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2
**Files:** `packages/session-pool/src/{domain/turn.ts,server/*}` and their tests, `tests/web/composition/compose.test.ts`

- [x] Done in `a5fbca68`, `4f3d889b`, `3a436f4a`, `dfbdf53b`, `53f3e209`.

---

## Task 4: Remove the excerpt of the agent's text — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 3

**Files:**
- Equal to `BASE` again: `crates/pi-acp/`, `packages/telemetry/`, `packages/decider-system-one/src/`, `packages/decider-system-one/tests/domain/rubric.test.ts`, `packages/session-pool/src/acp/`, `packages/session-pool/tests/acp/{updates.test.ts,v1/}`, `packages/session-pool/tests/testing/testbed.ts`, `packages/session-pool/src/server/{assemble,deps,launch,watch}.ts`, `apps/web/`
- Delete: `packages/session-pool/src/domain/{agent-report,fences,known-secrets,session-secrets,token-words}.ts` and their tests
- Modify: `packages/contracts/src/ports/decider/port.ts`, `packages/session-pool/src/domain/{turn,turn-record}.ts`, `packages/session-pool/src/server/{turn-log,live-sessions,recovery,effort-context,index}.ts`, `packages/session-pool/src/store/{migrations,schema,rows,records,session-repository}.ts`, `packages/session-pool/tests/fakes/session-repository.ts`
- Test: `packages/contracts/tests/ports/decider/validate.test.ts`, `packages/decider-system-one/tests/domain/{timeline,wire}.test.ts`, `packages/session-pool/tests/{domain/turn,server/turn-log,server/effort-context,server/effort-batch,store/migrations,testing/repository-contract}`, `tests/web/composition/milestones.test.ts`

- [x] **Step 1: Restore the untouched paths.** `git restore --source=f05b3552 --staged --worktree -- <the "equal to BASE" paths>` and `git rm` the deleted files.
- [x] **Step 2: Change the tests first.**
  - Remove every test and assertion about a report, message, secret, fence or warning. Remove `TIMELINE_REPORT_MAX_CHARS`, the `text` cases of `timeline.test.ts` and `wire.test.ts`, and `at` moving on a message.
  - `turn.test.ts` keeps: counts, end states, started call returns the same object, ended turn takes no update, instant of the last recorded change; and gains "Messages, warnings and permissions change nothing" (same object).
  - The contract suite: `latestTurns` leaves out every turn without a finished tool call.
  - `effort-batch.test.ts`: "Tool data and agent text are not sent" also emits a message `agent-text-marker`; the sent `turn` event has exactly the keys `at`, `failedToolCalls`, `state`, `toolCalls`, `type`.
  - `wire.test.ts`, "turn events reach the entry": the timeline holds a creation decision, an attempt and a turn, and the state keeps that order.
  - `milestones.test.ts`, "Repeated tool failures show in the next re-decision": `setup` loses its `knownSecrets` option. After `send("work")`, wait until the session is `running` before emitting. The last effort body holds a `turn` event with `state` `completed`, `toolCalls` 3 and `failedToolCalls` 3 and no `text` key; no body holds `secret-path`, `OUTPUT-MARKER` or `Still stuck`.
- [x] **Step 3: Run them to see them fail.** `bun test packages/session-pool packages/contracts packages/decider-system-one tests/web/composition/milestones.test.ts`; expected: assertion failures from the old shapes.
- [x] **Step 4: Implement** the Contracts table. `advanceTurn`: while `running`, a `completed` or `failed` tool call counts and sets `at`; `turn-ended` sets the state and `at`; everything else returns `turn`. `recordTurn` keeps its order, numbering and error handling.
- [x] **Step 5: Verify.**
  - `bun test packages/session-pool packages/contracts packages/decider-system-one tests/web/composition tests/repo/session-pool-guard.test.ts && task lint:types`; expected: 0 fail.
  - `git diff --stat f05b3552 -- <the "equal to BASE" paths>`; expected: empty. `git diff --stat f05b3552 -- . ':!openspec'` lists only files named under Tasks 1 to 5.
  - `rg -n 'AgentReport|agentReport|knownSecrets|report_cut|scrubText' packages/session-pool`; expected: no match.
- [x] **Step 6: Commit** `refactor(session-pool): send turn counts without the agent's text (#228)`

---

## Task 5: End-to-end check through the wired app — implements 5

**Covers:** 5.1, 5.2
**Difficulty:** Easy
**Blocked by:** Task 4

**Files:**
- Modify: none; the proof in Step 1 is reverted
- Kept as they are: `packages/session-pool/tests/acp/turns.test.ts`, `packages/session-pool/tests/testing/fake-acp-agent.ts` ("Tool arguments and output leave no trace in updates")

- [x] **Step 1: Prove that "Repeated tool failures show in the next re-decision" can fail.** Make `turnEvents` return no events, see the test fail, restore it.
- [x] **Step 2: Run `task check`.** Expected: exit 0. Commit only if a fix was needed.

---

## Scenario → test

Scenarios of the modified requirements that are not listed are unchanged; their existing tests keep covering them.

- Turn events reach the entry → `wire.test.ts`
- Turns share the bound of the timeline → `timeline.test.ts`
- Turn counts its tool calls → `turn.test.ts`
- Turn end reason is kept; Update outside a turn is not recorded; Turns survive a restart; A turn that cannot be stored → `turn-log.test.ts`
- Repeated tool failures reach the next re-decision → `effort-batch.test.ts`, `milestones.test.ts`
- The failure that leads to the decision is counted → `effort-batch.test.ts`
- Tool data and agent text are not sent → `effort-batch.test.ts`; arguments, paths and output: `acp/turns.test.ts`
- Only the latest turns are sent; Session without recorded turns; Shaping session sends its turns; Failed turn read keeps the decision → `effort-context.test.ts`

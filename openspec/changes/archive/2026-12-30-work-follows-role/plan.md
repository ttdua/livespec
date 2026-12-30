# Work Follows Role Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md` (decisions D1 to D12).

**Goal:** Work reaches the session that holds a role now, and a restart or a hung agent strands none of it.

**Architecture:** `session-pool` stores a role key per session, answers who holds a role, gathers unread Inputs for the holder and numbers generations. Every other module asks for the holder instead of keeping an id. One start step after the pool's recovery continues each open change and Shaping.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite, valibot, `bun:test`, e2e Army (replay only).

## Global Constraints

- Limits, verbatim from the specs: agent start 120 seconds; stop 10 seconds; implementer task 100,000 characters.
- Inside a transaction use only its `trx`; anything else deadlocks on the single connection.
- Timers go through `PoolTimers`; no test sleeps, no wall-clock deadline, no retry or raised timeout (`tests/repo/test-determinism.test.ts`).
- Production code has JSDoc only: no other comments, no type assertions, no lint suppressions.
- Logs and stored effect errors carry ids, codes and error names, never Input, answer or finding text.
- Tests live in `packages/<name>/tests/` and `tests/web/`. TDD: see each new test fail for the stated reason first.
- No new dependency. Migrations only as listed in Contracts.
- Existing scenarios in the deltas keep their tests; a test that asserts a stored session id or generation is changed with the port it uses.

## Review Focus

- The user double-clicks `New session` → one session (Task 4, "Two replacements at once").
- A user's answer arrives in the second the session is replaced → delivered once (Task 4, "Input during the replacement").
- The user interrupted, then the app restarts and the resume fails → the new session stays quiet (Task 7, "Automatic replacement keeps waiting").
- The app is closed while an agent is still starting → disposal ends and the session stays resumable (Task 3, "Disposing during a start leaves no timer").
- A database from before this change with a running change → the change keeps its session and gets no second one (Task 6, "A change stored with a session id reads as opened").

---

## Contracts

`Async<T, E>` is that of `@livespec/contracts`.

| Name | new / modified | Shape | public |
|---|---|---|---|
| `TransferOptions` | new | `{ readonly keep?: (input: Input) => boolean; readonly inUnit?: (trx: Kysely<InputsDb>, moved: readonly InputId[]) => Promise<void> }` | yes (`@livespec/inputs`) |
| `InputDelivery.transfer` | modified | `(from: SessionId, to: SessionId, opts?: TransferOptions) => Async<readonly InputId[], "same-session">` | yes |
| `sessions.role_key` | new column | `text not null default ''` (SQLite refuses a NOT NULL column without a default on a filled table); migration `202701090000_sessions_role_key` fills it with the role for `main` and `shaping`, else with `task_id` | stored |
| `roleKeyOf` | new | `(role: SessionRole, taskId: string) => string` in `domain/role.ts` | no |
| `SessionRecord.roleKey` / `NewSession.roleKey?`, `NewSession.holdAfter?` | new | `string`; `string` (default `roleKeyOf`); `number \| null` (default `null`) | yes |
| `SessionRepository.listBySubject` | modified | order `created_at`, then `rowid` | yes |
| `SessionRepository.moveTriggers` | new | `(ids: readonly InputId[], to: SessionId, trx: Kysely<SessionsTables>) => Promise<void>`; undecided ones only | yes |
| `RoleHolders`, `createRoleHolders` | new | `{ of(s: SessionId): Promise<SessionRecord \| undefined>; ofSubject(subject: SessionSubject): Promise<SessionRecord \| undefined> }`, `ofSubject` for the main or Shaping role; `(repo: Pick<SessionRepository, "find" \| "listBySubject">) => RoleHolders` | yes (`/server`) |
| `SessionView.current` | new | `boolean` | yes |
| `AGENT_START_LIMIT_MS`, `STOP_BOUND_MS` | new | `120_000` in `opening.ts`, `10_000` in `lifecycle.ts` | no |
| `openAgent` | modified | gains `agentId: AgentId` after `s`; at the limit answers `err("unavailable")` | no |
| `gatherUnread` | new | `(core: PoolCore, s: SessionId) => Promise<void>` in `server/gather.ts`; never rejects | no |
| `OpenSessionRequest` | modified | without `generation`; `+ readonly follows?: SessionId` | yes |
| `Replaced` | new | `{ readonly session: SessionId; readonly replaced: boolean }`; `replaced` is true only when a new session took over from another; false when none was stored or the first was opened | yes |
| `SessionPool.open` | modified | `(r) => Async<SessionId, "invalid-role" \| "store-failed" \| "work-closed">` | yes |
| `SessionPool.replace` | modified | `(s: SessionId, o?: { readonly inheritWait?: boolean }) => Async<Replaced, "session-not-found" \| "unavailable" \| "work-closed">` | yes |
| `SessionPoolDeps.openWork` | new | `(work: Pick<SessionRecord, "subject" \| "taskId">) => Promise<boolean>` | yes |
| `openWorkOf` | new | `(store) => SessionPoolDeps["openWork"]` in `composition/open-work.ts` | no |
| `ShapingSessionSource.read` | modified | `(shapingId: ShapingId) => Promise<ShapingSessionAnswer \| undefined>` | yes |
| `MainSessions` (`@livespec/changes`) = `MainSessionsPort` | modified | `open({ projectId, changeId }): Async<SessionId, "unavailable">`; `current(id: ChangeId): Promise<SessionId \| undefined>`; `replace(id): Async<Replaced, "unavailable">`; `replaceEnded(id)`, same result; `interrupt(id): Async<void, "unavailable">`; `close(id): Promise<void>` | yes |
| `InputSink` | modified | `enqueue` gains `class?: "instruction" \| "signal"` (default `instruction`); `+ given(q: { changeId: ChangeId; key: string }): Promise<"held" \| "earlier" \| "none">`. `held`: the holder has it in any state, or an earlier session has it unread; `earlier`: only earlier sessions have it, read; `none`: no session has it. A key matches itself and itself followed by `:<session id>` | yes |
| `IncomingFindings` | modified | `of(changeId)` answers those for a new context; `+ handOver(changeId: ChangeId): Promise<void>` | yes |
| `ChangeState` (started) | modified | `mainSessionOpened: boolean` replaces `mainSession` and `sessionGeneration`; an old row reads `true` when it has `mainSession` | yes / stored JSON |
| `decideSessionOpened` (`@livespec/changes`) | modified | `(change: Change, f: Facts) => Decision`, without `session`: the change keeps no id. Missing from the plan, found by the final review | yes |
| `InputRepository` (`@livespec/inputs`) | modified | `+ listBySessions(sessions: readonly SessionId[], states: readonly InputState[]): Promise<readonly Input[]>`; `transfer` gains an optional `keep`. The storage side of `InputListScope` and `TransferOptions`. Missing from the plan, found by the final review | yes |
| `ChangeRepository.started` | new | `() => Promise<readonly Change[]>` | yes |
| `ChangesService.mainSession` | new | `(id: ChangeId) => Promise<SessionId \| undefined>` | yes |
| `ChangesService.continueMainSessions` | new | `() => Promise<void>`; never rejects | yes |
| `ChangesPort.mainSession` (`@livespec/orchestrator`) | new | as `ChangesService.mainSession` | yes |
| `AskerSessions` (`@livespec/requests`) | new | `{ holderOf(asker: SessionId): Promise<SessionId> }`, an unknown id answers itself; `RequestsServiceDeps.askers` | yes |
| `decideRevise`, `decideReply` | modified | gain `holder: SessionId \| undefined` before `f` | yes: exported by `@livespec/requests`; the plan said no by mistake |
| `ParentSessions` (`@livespec/scouts`) | modified | `holderOf(dispatcher: SessionId, subject: SurveySubject): Promise<SessionId \| undefined>`, `undefined` for a closed subject; replaces `latestOfRole` | yes |
| `HandoffInputs` (`@livespec/reviews`) | modified | `held(changeId: ChangeId): Promise<{ session: SessionId; context?: string; handoffs: ReadonlySet<FindingId> } \| undefined>` replaces `contextDelivered`; `enqueue` as today, class `signal` | yes |
| `InputListScope` (`@livespec/inputs`) | modified | `+ { readonly sessionIds: readonly SessionId[] }`, in position order across the sessions. Added during apply: `held` has to see the unread Inputs of earlier main sessions in one query, and the only other scope reads the whole project. Approved by the user on 2026-12-30 | yes |
| `HeldHandoffs`, `handoffKey`, `findingOfHandoffKey` (`@livespec/reviews`) | new | the answer of `HandoffInputs.held`; `(id: FindingId) => string`; `(key: string) => FindingId \| undefined`. Added during apply so that the key format is written once. Approved by the user on 2026-12-30 | yes |
| Effect `reviews.handoff` | new | key `finding:<id>:handoff`; payload `{ findingId }` | stored |
| `ReviewsService.findingsForContext`, `handOverIncoming` | new | `(changeId) => Promise<readonly IncomingFinding[]>`; `(changeId) => Promise<void>` | yes |
| `LoopOpenRequest.follows` | new | `SessionId`, optional | yes |
| `Delivered` | modified | `+ { readonly kind: "busy" } \| { readonly kind: "work-closed" }`; the second was added during apply: a change that closed meanwhile halts the build at once | no |
| `MAX_TASK_CHARS`, `fitTask` | new | `100_000`; `(task: ImplementerTask) => string` in `server/fit-task.ts` | no |
| `fixloop_review.round_id` | removed | migration `202701090001_fixloop_drop_review_round` | stored |
| `FixLoopRepository.reviewsOfChange` | removed | the one of `@livespec/usage` stays | yes |
| `MainSessionsToken` | new | `MainSessions` in `composition/tokens.ts` | no |
| `SessionStartToken` | new | `{ readonly done: Promise<void> }` in `composition/wire-session-start.ts` | no |

---

## Task 1: Transfer that can leave Inputs behind — implements 1

**Covers:** 1.1
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/inputs/src/server/{transfer,input-delivery}.ts`, `packages/inputs/src/store/input-repository.ts`, `packages/inputs/src/index.ts`
- Test: `packages/inputs/tests/server/transfer.test.ts`, `packages/inputs/tests/store/input-repository.test.ts`

- [ ] **Step 1:** Add to `transfer.test.ts`: "Named Inputs stay" (A and B queued for `s1`, `keep: (i) => i.id === a` → result `[b]`, A still `queued` for `s1`, no transition added to A) and "Failing write moves nothing" (`inUnit` throws → the call rejects, both Inputs still belong to `s1`, no event published).
- [ ] **Step 2:** `bun test packages/inputs/tests/server/transfer.test.ts` → both fail: the option is ignored.
- [ ] **Step 3:** Implement `TransferOptions`. `keep` is evaluated on the rows read in the transaction; `inUnit` runs after the move, before the events.
- [ ] **Step 4:** `bun test packages/inputs` → PASS. Commit `feat(inputs): let a transfer leave Inputs behind (#455)`.

---

## Task 2: Who holds a role — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/session-pool/src/domain/role.ts`, `packages/session-pool/src/server/role-holders.ts`, `packages/session-pool/tests/server/role-holders.test.ts`
- Modify: `packages/session-pool/src/store/{schema,migrations,rows,records,session-repository}.ts`, `packages/session-pool/src/server/{deps,reads,index}.ts`, `packages/session-pool/tests/fakes/session-repository.ts`, `packages/session-pool/tests/testing/repository-contract.ts`, `packages/session-pool/tests/store/migrations.test.ts`
- Modify: `tests/web/composition/compose.test.ts`, `tests/web/timelines/service-support.ts`
- Temporary: `tests/web/composition/main-session-start.test.ts` (kept from Task 7 on)

- [ ] **Step 1:** Reproduce #388 before changing anything: in the temporary test wire the app with fakes, start a change whose agent start is held, dispose, build a new container on the same store, let the successor run a turn, call `changes.interrupt`. Expected on the unchanged code: ok, and the successor still `running`. Note the output in the change's `apply.md`, then remove the file; Task 7 adds it as a passing test.
- [ ] **Step 2:** Tests in `role-holders.test.ts`, one per scenario of "Role holder" and "Role holder reads", on `createBed({ sqlite: true })` and in memory. "Follower with another task" inserts with `roleKey` of the first session. Contract test: two sessions of one subject with equal `createdAt` and ids in reverse order list in insertion order. Migration test: rows of a main, a Shaping and a scout session get `main`, `shaping` and the task id.
- [ ] **Step 3:** Run them → fail: `createRoleHolders` is missing.
- [ ] **Step 4:** Implement the contracts of this task. `of` finds the session, then takes the last row of `listBySubject` with the same role and role key.
- [ ] **Step 5:** The "data directory from before" cases of `compose.test.ts` load whole migration sets while leaving older ones out, which the migrator refuses once a newer one ran: filter their fixtures to names below `202701090000`.
- [ ] **Step 6:** `bun test packages/session-pool tests/web` → PASS. Commit `feat(session-pool): tell which session holds a role (#455)`.

---

## Task 3: Agents that hang — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Modify: `packages/session-pool/src/server/{opening,launch,recovery,lifecycle}.ts`, `packages/contracts/tests/ports/agent-session/fake.ts`
- Test: `packages/session-pool/tests/server/{silent-start,lifecycle,shaping-replacements}.test.ts`, `packages/session-pool/tests/acp/adapter.test.ts`

- [ ] **Step 1:** Give the scripted port `holdDeliveries(): () => void`: a held `deliver` stays pending until released or until `close` of that session, which rejects it.
- [ ] **Step 2:** In `silent-start.test.ts`, with `bed.timers.tick`:
  - "Silent launch": `holdStarts`, tick 119_999 → `starting`; tick 1 → `failed`, slot free (a second launch is served with `totalSessions: 1`), one warning with `sessionId`, `agentId` and `limitMs: 120000`.
  - "Silent resume": the same after `recover`; the unread Input is still unread and `recovered()` resolves.
  - "Start within the limit": release at 119_000 → `idle`; tick 10_000 → still `idle`, `timers.pending()` is what it was before the launch.
  - "Answer after the limit": release after the limit → the port has no open session for the id.
  - "Disposing during a start leaves no timer": dispose while held → stored `starting`, `pending()` 0.
- [ ] **Step 3:** In `shaping-replacements.test.ts` "Silent Shaping agent": the limit passes → the next ensure opens after the 10 s delay; after three such failures the failure cap answers.
- [ ] **Step 4:** In `lifecycle.test.ts`:
  - "Stop of a hung agent": a running session with a held delivery; `close`, tick 10_000 → resolves, `closed`, one `session.ended` with reason `closed`, slot free.
  - "Slow agent is not killed": release at 9_000 → the port got one `close`, asked from the chain after the delivery ended.
  - "Interrupt of a hung agent": interrupt, tick 10_000 → not ended, no `close` on the port.
- [ ] **Step 5:** In `adapter.test.ts` "Closing a session rejects a request its agent never answers": a fake agent that ignores `_session/steering`; `deliver` pending, `close` → the delivery answers an error and the process is gone.
- [ ] **Step 6:** Run the four files → the new tests hang or find `starting`; the adapter test may pass already.
- [ ] **Step 7:** Implement D8. `stopSession` arms `STOP_BOUND_MS` when it queues on the chain and cancels it once `closeStored` starts. At the bound: set `live.closing`, then `port.close(s)`; a failure is logged as in `closeStored`.
- [ ] **Step 8:** `bun test packages/session-pool packages/contracts` → PASS. Commit `feat(session-pool): bound how long a silent agent is waited for (#455)`.

---

## Task 4: Inputs and generations follow the role — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5, 4.6
**Difficulty:** Very Hard
**Blocked by:** Task 1, Task 2, Task 3

**Files:**
- Create: `packages/session-pool/src/server/gather.ts`, `packages/session-pool/tests/server/gather.test.ts`
- Modify: `packages/session-pool/src/server/{open,reopen,replace,recovery,delivery,wake,context,deps,pool,index,main-sessions,shaping-sessions}.ts`, `packages/session-pool/src/store/{records,session-repository}.ts`, `packages/session-pool/tests/fakes/session-repository.ts`, `packages/session-pool/tests/testing/{support,repository-contract}.ts`
- Modify, without changing the `MainSessions` port, which Task 6 does: `poolMainSessions` and `fixture-sessions.ts` accept its `generation` and do not pass it on; `apps/web/src/lib/server/composition/{main-session-request,shaping-session-request}.ts` build requests without one
- Adjust to the new signatures: `packages/session-pool/tests/server/{slot-order,launch,silent-start,interrupt,shaping-replacements}.test.ts`, `packages/session-pool/tests/server/shaping-support.ts`, `tests/web/composition/{main-session-request,shaping-session-request,wire}.test.ts`, `tests/web/dev-fixture/fixture-sessions.test.ts`
- Test: `packages/session-pool/tests/server/{main-sessions,lifecycle,recovery,open,shaping-sessions}.test.ts`

**Interfaces:** Consumes `transfer` options, `createRoleHolders`, the stop bound. Produces `open`, `replace`, `Replaced`, `gatherUnread`.

- [ ] **Step 1:** `gather.test.ts`, one test per scenario of "Inputs follow the role" and "Inputs that do not follow at once". Fixed points:
  - "Input during the replacement": hold `port.close` of `s-1`, enqueue for `s-1`, release → the successor's agent gets the text once, `s-1`'s agent never.
  - "Replacement cut by a stop of the app": insert the successor directly, restart → delivered once.
  - "Successor replaced before it took over": three stored sessions, the Input on the first → the third gets it.
  - "Old task stays behind": keys `fix-loop:task:<old task>:1:1` and `fix-loop:note:e-1`; only the note moves. Task ids `unit:u-1:s-1` and `unit:u-1:s-10` are told apart: a key names a task when `:<task id>` is followed by `:` or the end.
  - "Disposing waits for a running gather": dispose while the transfer is held → it resolves only after the release.
- [ ] **Step 2:** `open.test.ts` "Open is idempotent per generation" without a generation; `main-sessions.test.ts`: "Two replacements at once" (two calls → one stored, `replaced` true and false), "Replacing a hung main session" (held delivery, tick 10_000), and the changed "Replace moves unread Inputs" with a handoff of class `signal`.
- [ ] **Step 3:** `recovery.test.ts` "Replaced session is not resumed"; `lifecycle.test.ts` "Replacement does not wait" stays and gets a sibling with `inheritWait: true` whose `signal` is not delivered; `shaping-sessions.test.ts` "Ensuring does not wait for the agent" (held delivery → `ensure` resolves, and `close` after it ends within the bound).
- [ ] **Step 4:** Run these files → fail.
- [ ] **Step 5:** Implement `gatherUnread` (D2). It runs off the pool's serial chain; it never takes or awaits that chain, the delivery it schedules included, and only `recoverOne` awaits it from there. `PoolCore` gets a set `gathers`, which `dispose` drains until it is empty after the chains and the scheduler are idle. It schedules a delivery to the holder when something moved. `scheduleDelivery` and `serveWake` hand a session that lost its role to it; `proceedFor` refuses an Input once the role is lost.
- [ ] **Step 6:** Implement D3 in `open` and `replace`: store, stop every other session of the role that has not ended, gather, hand off, kick. `open` with `follows` inherits the role key and gathers. `reopen` keeps the role key and calls `gatherUnread` in place of `transfer`, so a subagent's open triggers move too. Concurrent `replace` calls of one role run one after the other; the later finds `s` superseded and answers the holder.
- [ ] **Step 7:** Recovery: a superseded session is closed; a holder is gathered for before `resumeOne` or `requestLaunch`. `recoverOne` runs on the session's chain, so it ends the session with `endSession` (event `stop`, reason `closed`) and never calls `stopSession`, which would wait for that chain for ever. At recovery the gather is awaited: no delivery runs yet.
- [ ] **Step 8:** `bun test packages/session-pool packages/changes tests/web/composition` → PASS. Commit `feat(session-pool)!: let Inputs and generations follow the role (#455)`.

---

## Task 5: Closed work and cut turns — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Hard
**Blocked by:** Task 4

**Files:**
- Create: `apps/web/src/lib/server/composition/open-work.ts`, `packages/session-pool/tests/server/closed-work.test.ts`, `tests/web/composition/open-work.test.ts`
- Modify: `packages/session-pool/src/server/{deps,open,replace,launch,recovery,cut-turn}.ts`, `packages/session-pool/tests/testing/testbed.ts` (option `openWork`, default open), `apps/web/src/lib/server/composition/wire-sessions.ts`; test seeds in `tests/web` that open a session for a change that is not started
- Test: `packages/session-pool/tests/server/cut-turn.test.ts`

- [ ] **Step 1:** `closed-work.test.ts`, one test per scenario of "No session for closed work" and "Stored sessions of closed work", plus a `resting` session of closed work that ends `closed`.
- [ ] **Step 2:** `cut-turn.test.ts`: replace "A main session gets no signal", "A scout session gets no signal" and "A main session gets no signal when a recovery dies …" by "Main session continues", "Other roles continue" (Shaping, scout) and "Interrupted main session is not woken"; "Two restarts without a turn" → one Input with the prefix `session:<id>:continue:`.
- [ ] **Step 3:** Run → fail.
- [ ] **Step 4:** Implement D7: asked before an insert in `open` and `replace`, on the chain in `launchOnChain` before the launch, and in `recoverOne` first of all, for which recovery also lists `resting` sessions. Both `launchOnChain` and `recoverOne` run on the session's chain, so they end it with `endSession` (event `stop`, reason `closed`), never with `stopSession`. In `cut-turn.ts` drop the role list and return when `rec.holdAfter !== null`.
- [ ] **Step 5:** `open-work.test.ts`: `openWorkOf` on real repositories for a started, a not started, an abandoned and an unknown change, an active and a declined Shaping, an active and an ended dispatch, an open and a submitted survey, an unknown task; and the two scenarios of "Open work wiring" through the composed app.
- [ ] **Step 6:** `bun test packages/session-pool tests/web` → PASS. Commit `feat(session-pool): start nothing for closed work and continue every cut turn (#455)`.

---

## Task 6: The main session is addressed by its change — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5, 6.6
**Difficulty:** Very Hard
**Blocked by:** Task 4, Task 5

**Files:**
- Create: `packages/changes/src/server/brief-main-session.ts`
- Modify: `packages/changes/src/domain/{change,lifecycle,status}.ts`, `packages/changes/src/server/{ports,start,phase-entry,port-effects,commands,phases,changes-service}.ts`, `packages/changes/src/store/{rows,change-repository}.ts`, `packages/changes/tests/{domain/testkit,fakes/ports,fakes/repository,server/test-support,testing/repository-contract}.ts`
- Modify: `packages/session-pool/src/server/{main-sessions,effort-context}.ts`
- Modify: `packages/orchestrator/src/server/{ports,forward}.ts`, `packages/orchestrator/tests/testing/fake-ports.ts`
- Modify in `apps/web/src/lib/server/composition/`: `changes-adapters`, `requests-adapters`, `review-requests`, `reviews-adapters`, `loop-units`, `loop-sessions`, `unit-advisor`, `orchestrator-adapters`, `wire-reviews`, `wire-requests`, `wire-fix-loop`, `wire-units`, `wire-sessions`, `tokens`, `wire`
- Modify: `apps/web/src/lib/features/timelines/{domain/bodies,server/timeline-actions}.ts`, `apps/web/src/lib/features/dev-fixture/server/{fixture-sessions,timeline-seed-steps}.ts`
- Test: `packages/changes/tests/server/{start,phase-entry,commands,phases}.test.ts`, `packages/session-pool/tests/server/{main-sessions,effort-context}.test.ts`, `packages/orchestrator/tests/server/forward.test.ts`, `tests/web/timelines/{timeline-actions,timeline.service}.test.ts`, `tests/web/composition/{loop-adapters,reviews-adapters,review-requests-adapter,timelines}.test.ts`

- Adjust to the port and the state: `tests/web/support/sessions.ts`, `tests/web/{board,timelines}/support.ts`, `tests/web/composition/support/{shipping-world,real-git}.ts`, `tests/web/composition/{change-units,reviews,requests,wire}.test.ts`, `tests/web/dev-fixture/{fixture-sessions,fixture-signals}.test.ts`, `packages/changes/tests/{domain/lifecycle,fakes/ports}.test.ts`; `task lint:types` finds any other

**Interfaces:** Produces `MainSessions`, `InputSink.given`, `IncomingFindings.handOver`, `ChangesService.mainSession`. Until Task 9, `handOver` does nothing and `of` keeps its answer.

- [ ] **Step 1:** `start.test.ts`: "Successor is briefed once", "Successor of a successor", "Unread briefing is not repeated", and the changed scenarios of "Main session". The fake sink answers `given` from what it holds per session. Suffixed keys are `change:<id>:context:s-2` and `change:<id>:phase:define:1:s-2`, class `signal`.
- [ ] **Step 2:** `repository-contract.ts`: "A change stored with a session id reads as opened" (raw JSON with `mainSession` and `sessionGeneration`) and one without → not opened; `started()` lists started changes only.
- [ ] **Step 3:** `commands.test.ts`, `phases.test.ts`, `phase-entry.test.ts`: "Abandon closes the successor", "Interrupt keeps the phase", "Phase entry reaches the successor". `main-sessions.test.ts`: "Interrupt reaches the successor", "App start meets New session", a `replace` that arrives while a `replaceEnded` runs opens its own session without the wait, `open` replaces an ended holder, `close` stops every main session that has not ended.
- [ ] **Step 4:** `effort-context.test.ts` "A suffixed context is a context Input": `isContextInputKey("change:c-1:context:s-2")` is true.
- [ ] **Step 5:** `tests/web/composition/milestones.test.ts`: `inputSinkOf` answers `given` for all four states (holder has it; earlier session has it unread; earlier session has read it; nobody has it), each for the plain and the suffixed key, and an enqueue with a trigger resolves while the agent's delivery is held.
- [ ] **Step 6:** `timelines.test.ts` "Dialog follows the successor"; `timeline-actions.test.ts` "Interrupt" and "New session" with a replaced main session; `forward.test.ts` forwards to `mainSession(id)`.
- [ ] **Step 7:** Run them → fail.
- [ ] **Step 8:** Implement D4 and D5. In the pool adapter `replaceEnded` opens when there is no holder (`replaced: false`), answers a holder that has not ended, else replaces with `inheritWait`; `open` is `replaceEnded` without that result. Replacements of one change share one chain; a `replace` joins only a running `replace`, with `replaced: false`. A `session-replaced` row is written only for `replaced: true`. While `mainSessionOpened` is false, `ensureMainSession` calls `open` and records it. `inputSinkOf` enqueues triggered Inputs with `{ delivery: "background" }`.
- [ ] **Step 9:** Bind the port once under `MainSessionsToken`: `a.mainSessions` when passed, else the pool's adapter. The changes service and every reader outside a transaction ask `current(changeId)` of it, resolved at the call so no resolution cycle forms. `FakeMainSessions` and the projects without `usePool` of `fixture-sessions.ts` remember the last id per change and answer it; they store no session row.
- [ ] **Step 10:** Replace each read of `state.mainSession` that way. Only `review-requests.ts` reads inside a transaction: `createRoleHolders` on a repository bound to `uow.trx`; a test that needs an asker there stores a pool session. `rg -n "state\.mainSession\b|sessionGeneration" packages apps` finds only `store/rows.ts` of changes.
- [ ] **Step 11:** `bun test packages tests/web && task lint:types && task e2e:technical:replay && task e2e:journeys:replay` → PASS. Commit `feat(changes)!: address the main session by its change (#455)`.

---

## Task 7: App start continues ended sessions — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4
**Difficulty:** Hard
**Blocked by:** Task 5, Task 6

**Files:**
- Create: `apps/web/src/lib/server/composition/wire-session-start.ts`, `packages/changes/src/server/continue-main-sessions.ts`, `packages/changes/tests/server/continue-main-sessions.test.ts`, `tests/web/composition/main-session-start.test.ts`
- Modify: `packages/changes/src/server/changes-service.ts`, `packages/session-pool/src/server/recovery.ts`, `apps/web/src/lib/server/composition/{wire-shaping-sessions,tokens,compose,wire}.ts`
- Modify: `tests/web/support/sessions.ts` (calls `startShapingSessions` itself today; it resolves `SessionStartToken` instead)
- Test: `packages/session-pool/tests/server/recovery.test.ts`, `tests/web/composition/shaping-sessions.test.ts`

- [ ] **Step 1:** `continue-main-sessions.test.ts`: every scenario of "Main session at app start" and "Limits of the app start step" on the fakes, with the row's actor `application`.
- [ ] **Step 2:** `recovery.test.ts`: "Starting main session is failed"; "Starting sessions are failed and opened again" keeps its subagent half.
- [ ] **Step 3:** `main-session-start.test.ts` through the composed app: the case of #388 (Interrupt stops the successor, `Pause` closes nothing, the pass ends while an agent holds its delivery, one `New session` after the restart opens one session, generations are distinct), "Automatic replacement keeps waiting", "Instruction ends an inherited wait".
- [ ] **Step 4:** `shaping-sessions.test.ts`: "Failed resume is replaced at once", "Limits apply to the replacement", "Container without an origin". Tests that expected a session right after the build set the origin and await `SessionStartToken`'s `done`.
- [ ] **Step 5:** Run → fail.
- [ ] **Step 6:** Implement D6. `wire-session-start.ts` races `pool.recovered()` with its disposal, then runs `continueMainSessions()` (one change after another: `open` while its main session is not recorded, else `replaceEnded`, then the briefing) and `startShapingSessions(r)` side by side; both log their own failures. It is resolved in `compose.ts` in place of `startShapingSessions`, after the services it uses, so it is disposed before them; disposal waits for the running step. `session.ended` of a Shaping session is ignored until the step begins.
- [ ] **Step 7:** `bun test packages/changes packages/session-pool tests/web` → PASS. Commit `feat(web): continue ended main and Shaping sessions at app start (#455)`.

---

## Task 8: The holder counts as the asker — implements 8

**Covers:** 8.1, 8.2, 8.3
**Difficulty:** Normal
**Blocked by:** Task 6

**Files:**
- Modify: `packages/requests/src/domain/{rounds,thread}.ts`, `packages/requests/src/server/{ports,deps,commands,input-effect}.ts`, `packages/requests/src/index.ts`, `packages/requests/tests/{fakes/ports,server/test-support}.ts`, `packages/scouts/src/server/{ports,effect-handlers}.ts`, `packages/scouts/tests/fakes/ports.ts`
- Modify in `apps/web/src/lib/server/composition/`: `wire-requests`, `request-unit-deps`, `reviewed-shapings`, `scouts-adapters`
- Test: `packages/requests/tests/domain/{rounds,thread}.test.ts`, `packages/requests/tests/server/{commands,input-effect}.test.ts`, `packages/scouts/tests/server/effect-handlers.test.ts`, `tests/web/composition/{requests,reviewed-shapings-adapter,scouts-adapters}.test.ts`

- [ ] **Step 1:** Tests: "Successor revises", "Unrelated session is refused" (another session and the replaced `s-1`), "Successor replies", "Answer reaches the successor", "Asker replaced while the answer is on its way" (the last one in `tests/web/composition/requests.test.ts`, with the trigger read from the session repository), "Closed session of an open Shaping", "Closed subject gets no Input" with a declined Shaping.
- [ ] **Step 2:** Run → fail with `not-the-asker`, or the Input at `s-1`.
- [ ] **Step 3:** Implement D9. The holder is read in `gather`, before the unit. `ofShaping` answers the holder of an active Shaping in any state.
- [ ] **Step 4:** `bun test packages/requests packages/scouts tests/web/composition` → PASS. Commit `feat(requests): let the successor of an asker answer for it (#455)`.

---

## Task 9: Durable handoff of a moved finding — implements 9

**Covers:** 9.1, 9.2, 9.3
**Difficulty:** Hard
**Blocked by:** Task 6

**Files:**
- Modify: `packages/reviews/src/server/{handoff,closing,effect-handlers,ports,reads,reviews-service}.ts`, `packages/reviews/src/index.ts`, `packages/reviews/tests/fakes/ports.ts`, `apps/web/src/lib/server/composition/{reviews-adapters,wire-reviews}.ts`
- Test: `packages/reviews/tests/server/{closing,effect-handlers,reads}.test.ts`, `tests/web/composition/{reviews,reviews-adapters}.test.ts`

- [ ] **Step 1:** Service tests for each row of the table in D10 and for "Another text names the finding", "Failed handoff keeps the disposition", "Closed or removed target".
- [ ] **Step 2:** Composition tests in `reviews.test.ts`: "Stop right after the disposition", "Finding recorded while the context is written" (the fake `IncomingFindings` read is held while `f1` is moved and its effect runs), "Successor learns of an earlier finding once", "Handoff to an interrupted session"; in `reviews-adapters.test.ts` "Context Input is found in one query".
- [ ] **Step 3:** Run → fail.
- [ ] **Step 4:** Implement D10. `closeFindings` and `record` pass the effect in `Written.effects`; `handOff` is removed. One function decides for the effect and for `handOverIncoming`. `incomingText` in `packages/changes/src/server/start.ts` keeps its line format, which the match relies on; a test in `reviews.test.ts` pins the two together.
- [ ] **Step 5:** `bun test packages/reviews packages/changes tests/web/composition` → PASS. Commit `feat(reviews): hand a moved finding over through the outbox (#455)`.

---

## Task 10: Successors and busy sessions in the fix loop — implements 10

**Covers:** 10.1, 10.2, 10.3, 10.4, 10.5, 10.6
**Difficulty:** Hard
**Blocked by:** Task 5, Task 6, Task 11

**Files:**
- Modify: `packages/fix-loop/src/server/{ports,implementer-request,deliver-task,building-step,build-events}.ts`, `packages/fix-loop/src/store/{schema,rows,migrations,fix-loop-repository}.ts`, `packages/fix-loop/tests/{fakes/sessions,server/test-support}.ts`
- Test: `packages/fix-loop/tests/server/{start-round,dispatch-reviewer,dispatch-verifier,review-steps}.test.ts`, `packages/fix-loop/tests/store/fix-loop-repository.test.ts`, `tests/web/composition/{fix-loop,compose}.test.ts` (the fixtures of Task 2, step 5)

- [ ] **Step 1:** `start-round.test.ts`: "Round five on a busy session" (the fake answers `session-busy` once; the step waits; after the turn end the calls are effort, then one task), "Round five on a session that is launching" (`session.created` leads to the next step), "New dispatch starts clean" (the request has no `follows`), and a round 4 whose request follows the session of round 3.
- [ ] **Step 2:** `fix-loop.test.ts` through the app: "Unread note reaches the replacement", "Late successor of an ended dispatch", "Successor of a running dispatch", "Predecessor closed after its successor", and in "Five rounds through the app" the rounds 1 to 5 on `unit.attempt-finished`. First run the busy case of #371 on the unchanged code and note whether the task went out below the highest effort.
- [ ] **Step 3:** Run → fail.
- [ ] **Step 4:** Implement: `follows` is the latest session of the newest attempt opened at or after `build.dispatchedAt`; `session-busy` makes `deliverTask` answer `busy` and the step `wait`; `sessionEnded` with reason `closed` records no stop when `ofTask` lists a newer session.
- [ ] **Step 5:** Add the migration with a test on a filled table; move the assertions that use `reviewsOfChange` to `activeReviews` or `review(id)`, then remove it.
- [ ] **Step 6:** `bun test packages/fix-loop tests/web/composition` → PASS. Commit `feat(fix-loop): keep notes, effort and closed reviews right across sessions (#455)`.

---

## Task 11: Bounded implementer task — implements 11

**Covers:** 11.1
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/fix-loop/src/server/fit-task.ts`, `packages/fix-loop/tests/server/fit-task.test.ts`
- Modify: `packages/fix-loop/src/server/{task-text,deliver-task}.ts`

- [ ] **Step 1:** Tests for the four scenarios, on the rendered text's `length`, plus: findings full of `</data>` still fit (escaping adds characters); 5,000 findings whose titles alone do not fit → the last are left out and counted; a task of exactly 100,000 characters is not cut.
- [ ] **Step 2:** Run → fail: the module is missing.
- [ ] **Step 3:** Implement D12. Cuts are pure functions on `ImplementerTask`, applied in the order of the spec. The fact is labelled `Left out`, for example `reports of rounds 1, 2; finding texts shortened`.
- [ ] **Step 4:** `bun test packages/fix-loop` → PASS. Commit `feat(fix-loop): bound the implementer task (#455)`.

---

## Task 12: Acceptance and docs — implements 12

**Covers:** 12.1, 12.2, 12.3
**Difficulty:** Normal
**Blocked by:** Task 7, Task 8, Task 9, Task 10, Task 11

**Files:**
- Create: `tests/web/composition/restart-acceptance.test.ts`
- Modify: `docs/design/workbench/30-platform.md`, `docs/design/workbench/20-agents.md`

- [ ] **Step 1:** One test per stop point, on the composed app with the scripted agent, each with a failing resume and with a working one: after the Start commit; while the main session starts; with an unread Input; during a turn whose Inputs were read; with an open question; after the user's answer and before its effect; with an open Define gate. Each asserts: every Input reaches the change's main session once, the request is still open or answered once, and one main session has not ended.
- [ ] **Step 2:** §7: "Session recovery resumes sessions of closed subjects" follows; add "Handoff of a moved finding (`reviews`)", R4, follows; the priority and paused row names #463. `20-agents.md`: the successor at app start and the two limits.
- [ ] **Step 3:** `task check`, `task test:os`, `task e2e:technical:replay`, `task e2e:journeys:replay` → PASS without a new recording.
- [ ] **Step 4:** Commit `test(web): prove that a restart loses no work before the Define gate (#455)`.

---

## Scenario → test

New scenarios have a test of the same name in the file listed. Unchanged and edited scenarios keep the test that covers them today.

**change-lifecycle**

- Failed resume is replaced → `packages/changes/tests/server/continue-main-sessions.test.ts` (new)
- Session that died before the stop → `tests/web/composition/main-session-start.test.ts` (new)
- Session left starting → `packages/changes/tests/server/continue-main-sessions.test.ts` (new)
- Resumed session is kept → `packages/changes/tests/server/continue-main-sessions.test.ts` (new)
- Start cut before its session → `packages/changes/tests/server/continue-main-sessions.test.ts` (new)
- Successor ends too → `packages/changes/tests/server/continue-main-sessions.test.ts` (new)
- Stop before the opening was recorded → `packages/changes/tests/server/continue-main-sessions.test.ts` (new)
- One change fails → `packages/changes/tests/server/continue-main-sessions.test.ts` (new)
- Successor is briefed once → `packages/changes/tests/server/start.test.ts` (new)
- Successor of a successor → `packages/changes/tests/server/start.test.ts` (new)
- Unread briefing is not repeated → `packages/changes/tests/server/start.test.ts` (new)
- Abandon closes the successor → `packages/changes/tests/server/commands.test.ts` (new)
- Phase entry reaches the successor → `packages/changes/tests/server/phase-entry.test.ts` (new)
- Interrupt keeps the phase; Abandoned name stays taken; Dependent of an abandoned change; Abandon during a merge → `packages/changes/tests/server/commands.test.ts`
- Repeated entry is enqueued once → `packages/changes/tests/server/phase-entry.test.ts`
- Merge needs the Ship gate; Merge satisfies dependents; Merge and doc versions commit together; Refused delta keeps the change open; Next phase sends the phase entry with its milestone; Return sends the phase entry with the return; Stuck raised sends no phase entry; Refused move sends nothing; Merge sends no phase entry; Failed render does not refuse the move; Refused enqueue does not refuse the move; Change without a main session → `packages/changes/tests/server/phases.test.ts`
- Signals and the change both give reasons → `packages/changes/tests/server/reads.test.ts`
- Start opens the session and delivers the package; A failed session open is retried; A failed first phase entry is retried; Retry after the change moved delivers the current phase; New main session; Incoming findings are delivered at Start → `packages/changes/tests/server/start.test.ts`
- Abandon releases spec locks → `tests/web/composition/change-units.test.ts`

**composition-root**

- Abandoned change at a restart → `tests/web/composition/open-work.test.ts` (new)
- Ended review at a restart → `tests/web/composition/open-work.test.ts` (new)
- Dialog follows the successor → `tests/web/composition/timelines.test.ts` (new)
- Failed resume is replaced at once → `tests/web/composition/shaping-sessions.test.ts` (new)
- Limits apply to the replacement → `tests/web/composition/shaping-sessions.test.ts` (new)
- Container without an origin → `tests/web/composition/shaping-sessions.test.ts` (new)
- Container from AppConfig; Default attention source reports nothing; App settings default from the home directory; Settings reach the adapters; Tea config path reaches the forge services; No DSN binds the no-op tracer; DSN binds the Sentry adapters; Durable docs service uses the app store; Model pools service uses the app store and limits; Orchestrator keys live in the data directory; Project and pool guard each other; Data directory from before the orchestrator providers migration; Data directory from before the mcp migrations; Data directory from before the dialogs migrations; Data directory from before the mcplibrary migrations; Skill library service uses the app store and data dir; MCP library service reads variables from the process environment; Pack switch guard is wired; Data directory from before the packs migrations; Data directory from before the changes migrations; Data directory from before the sessions migrations; Data directory from before the requests migrations; Data directory from before the shapings migrations; Data directory from before the units migrations; Data directory from before the reviews migrations → `tests/web/composition/compose.test.ts`
- Durable docs item source feeds the index; Living requirement is evidence → `tests/web/composition/doc-items.test.ts`
- Any command's effect runs without the timer; A duplicate effect kind fails composition; Failed effect is logged at error; Retry through the failed effects service runs the effect; Retry of an effect that is not failed; Effects are not woken by events; Outbox retention reads the app setting → `tests/web/composition/effects.test.ts`
- Attention source counts waiting requests → `tests/web/composition/notifications.test.ts`
- Open request shows waiting for you; Answer reaches the asker and clears the draft; Abandoning a change withdraws its requests → `tests/web/composition/requests.test.ts`
- Review exit check is bound; Gates and units read the reviews; Finding decisions resume at start; Follow-up effect handler is registered → `tests/web/composition/reviews.test.ts`
- Started change gets a main session; Recovery waits for the origin; Disposal keeps sessions resumable → `tests/web/composition/sessions.test.ts`
- Request from an active Shaping; No request for a closed Shaping → `tests/web/composition/shaping-session-request.test.ts`
- A failing handler is logged; Disposed container ignores Shaping events; Activating a Shaping opens its session; Queued Shaping gets its session on activation; Approving or declining closes the session; A failed Shaping session is replaced; Added source reaches the running session; Source added to a queued Shaping waits; Declining cancels a waiting replacement; Disposed container opens no waiting replacement; Start opens the missing session; A restart opens no second session → `tests/web/composition/shaping-sessions.test.ts`
- Timelines resolve → `tests/web/composition/timelines.test.ts`
- Units exit check can be replaced; Unit item source feeds the index; Change item source feeds the index → `tests/web/composition/units.test.ts`
- Store is closed last; Container from fakes; Wired item sources feed the index; Input queue from fakes; Shared read tools are registered; Unwired status reader answers unavailable; Default project forge reads the connected project's issue; Unwired project forge answers unavailable; Default project forge carries the Shaping effects; Usage from fakes; Retention sweep stops on dispose; Started change holds the project's pack; Open Shaping holds the project's pack; Approved Shaping reaches the forge through the outbox; Failed forge effects are retried at the next start; Effects dispatcher stops on dispose → `tests/web/composition/wire.test.ts`
- Dev fixture effect can be seeded failed → `tests/web/dev-fixture/fixture-effects.test.ts`
- Dev fixture projects use a pool model → `tests/web/dev-fixture/fixture-provider.test.ts`

**fix-loop**

- Round five on a busy session → `packages/fix-loop/tests/server/start-round.test.ts` (new)
- Round five on a session that is launching → `packages/fix-loop/tests/server/start-round.test.ts` (new)
- New dispatch starts clean → `packages/fix-loop/tests/server/start-round.test.ts` (new)
- Unread note reaches the replacement → `tests/web/composition/fix-loop.test.ts` (new)
- Late successor of an ended dispatch → `tests/web/composition/fix-loop.test.ts` (new)
- Predecessor closed after its successor → `tests/web/composition/fix-loop.test.ts` (new)
- Successor of a running dispatch → `tests/web/composition/fix-loop.test.ts` (new)
- Long history is cut → `packages/fix-loop/tests/server/fit-task.test.ts` (new)
- Long findings are shortened → `packages/fix-loop/tests/server/fit-task.test.ts` (new)
- Long requirements → `packages/fix-loop/tests/server/fit-task.test.ts` (new)
- Task within the limit → `packages/fix-loop/tests/server/fit-task.test.ts` (new)
- Nothing left to fix; Finding that waits for a decision → `packages/fix-loop/tests/server/finish-round.test.ts`
- Review completed; Reviewer dies; Verdicts given; Finding could not be checked; Change moved during the review; Change moved during a verification; Finding closed before its verdict; Reviewer goes silent → `packages/fix-loop/tests/server/review-steps.test.ts`
- Five red rounds; Model without max; Larger budget of a pack; Round four without a session; Round four dispatched again; Round four knows the history; Implementer dies in round 2; Round four session dies in round five; Repeated deaths halt; Successor of a starting session is kept → `packages/fix-loop/tests/server/start-round.test.ts`
- Return to define; Only the amended unit stops; Amendment during a finish; Changed unit loses its resting session; Interrupt halts the loop; Stopped while its finish waits; One session closed; Left and re-entered during a finish; Dispatch after a stop → `packages/fix-loop/tests/server/stops.test.ts`
- Resumed round; Fresh owner; Merge conflict; Agent text stays data → `packages/fix-loop/tests/server/task-text.test.ts`

**inputs**

- Named Inputs stay → `packages/inputs/tests/server/transfer.test.ts` (new)
- Failing write moves nothing → `packages/inputs/tests/server/transfer.test.ts` (new)
- Unread Inputs reach the replacement session; Restart keeps the queue; Transfer onto the same session is refused → `packages/inputs/tests/server/transfer.test.ts`

**requests**

- Successor revises → `packages/requests/tests/server/commands.test.ts` (new)
- Unrelated session is refused → `packages/requests/tests/server/commands.test.ts` (new)
- Successor replies → `packages/requests/tests/server/commands.test.ts` (new)
- Answer reaches the successor → `packages/requests/tests/server/input-effect.test.ts` (new)
- Asker replaced while the answer is on its way → `tests/web/composition/requests.test.ts` (new)
- Repeated effect adds no second Input; Missing session ends the effect; Removed request ends the effect → `packages/requests/tests/server/input-effect.test.ts`
- Discuss keeps the request open; Refused message publishes nothing; Application-raised request reaches the main session; Failed enqueue keeps the answer; Input is committed with the command; Refused command stores no effect → `packages/requests/tests/user/answers.test.ts`
- Shaping review notes reach the current session → `packages/requests/tests/user/review-answers.test.ts`

**review-findings**

- Stop right after the disposition → `tests/web/composition/reviews.test.ts` (new)
- Finding recorded while the context is written → `tests/web/composition/reviews.test.ts` (new)
- Successor learns of an earlier finding once → `tests/web/composition/reviews.test.ts` (new)
- Handoff to an interrupted session → `tests/web/composition/reviews.test.ts` (new)
- Closed or removed target → `packages/reviews/tests/server/closing.test.ts` (new)
- Another text names the finding → `packages/reviews/tests/server/closing.test.ts` (new)
- Failed handoff keeps the disposition; Linked to a running change → `packages/reviews/tests/server/closing.test.ts`
- Target started before the disposition is recorded → `packages/reviews/tests/server/effect-handlers.test.ts`
- Context Input is found in one query → `tests/web/composition/reviews-adapters.test.ts`
- A new change gets the finding once → `tests/web/composition/reviews.test.ts`

**scout-results**

- Closed session of an open Shaping → `tests/web/composition/scouts-adapters.test.ts` (new)
- Shaping session receives the result; Delivery runs twice; Replaced parent receives the result; Failed parent keeps the result for its replacement; Abandoned survey is reported; Closed subject gets no Input → `packages/scouts/tests/server/effect-handlers.test.ts`

- Scout closed after submit; Scout resumed after submit is closed; Failed parent keeps the result for its replacement → `tests/web/composition/wire.test.ts`

**session-pool**

- Ended session holds until it is replaced → `packages/session-pool/tests/server/role-holders.test.ts` (new)
- Other tasks are other roles → `packages/session-pool/tests/server/role-holders.test.ts` (new)
- Follower with another task → `packages/session-pool/tests/server/role-holders.test.ts` (new)
- Sessions stored at the same instant → `packages/session-pool/tests/server/role-holders.test.ts` (new)
- Successor holds the role → `packages/session-pool/tests/server/role-holders.test.ts` (new)
- Late Input reaches the successor → `packages/session-pool/tests/server/gather.test.ts` (new)
- Input during the replacement → `packages/session-pool/tests/server/gather.test.ts` (new)
- Replacement cut by a stop of the app → `packages/session-pool/tests/server/gather.test.ts` (new)
- Successor replaced before it took over → `packages/session-pool/tests/server/gather.test.ts` (new)
- Open effort trigger moves → `packages/session-pool/tests/server/gather.test.ts` (new)
- Old task stays behind → `packages/session-pool/tests/server/gather.test.ts` (new)
- Input waits for a successor → `packages/session-pool/tests/server/gather.test.ts` (new)
- Replacing for a closed change → `packages/session-pool/tests/server/closed-work.test.ts` (new)
- Unreadable answer → `packages/session-pool/tests/server/closed-work.test.ts` (new)
- Closed change at a restart → `packages/session-pool/tests/server/closed-work.test.ts` (new)
- Approved Shaping at a restart → `packages/session-pool/tests/server/closed-work.test.ts` (new)
- Subject closed while a launch waits → `packages/session-pool/tests/server/closed-work.test.ts` (new)
- Silent launch → `packages/session-pool/tests/server/silent-start.test.ts` (new)
- Silent resume → `packages/session-pool/tests/server/silent-start.test.ts` (new)
- Start within the limit → `packages/session-pool/tests/server/silent-start.test.ts` (new)
- Answer after the limit → `packages/session-pool/tests/server/silent-start.test.ts` (new)
- Silent Shaping agent → `packages/session-pool/tests/server/shaping-replacements.test.ts` (new)
- Stop of a hung agent → `packages/session-pool/tests/server/lifecycle.test.ts` (new)
- Slow agent is not killed → `packages/session-pool/tests/server/lifecycle.test.ts` (new)
- Interrupt of a hung agent → `packages/session-pool/tests/server/lifecycle.test.ts` (new)
- Two replacements at once → `packages/session-pool/tests/server/main-sessions.test.ts` (new)
- App start meets New session → `packages/session-pool/tests/server/main-sessions.test.ts` (new)
- Replacing a hung main session → `packages/session-pool/tests/server/main-sessions.test.ts` (new)
- Interrupt reaches the successor → `packages/session-pool/tests/server/main-sessions.test.ts` (new)
- Replaced session is not resumed → `packages/session-pool/tests/server/recovery.test.ts` (new)
- Starting main session is failed → `packages/session-pool/tests/server/recovery.test.ts` (new)
- Other roles continue → `packages/session-pool/tests/server/cut-turn.test.ts` (new)
- Main session continues → `packages/session-pool/tests/server/cut-turn.test.ts` (new)
- Interrupted main session is not woken → `packages/session-pool/tests/server/cut-turn.test.ts` (new)
- Two restarts without a turn → `packages/session-pool/tests/server/cut-turn.test.ts` (new)
- Automatic replacement keeps waiting → `tests/web/composition/main-session-start.test.ts` (new)
- Instruction ends an inherited wait → `tests/web/composition/main-session-start.test.ts` (new)
- Held Input survives an interrupt → `packages/session-pool/tests/acp/turns.test.ts`
- Idle session is left alone → `packages/session-pool/tests/server/cut-turn.test.ts`
- Wait survives a restart; Replacement does not wait; Interrupt of an idle session starts no wait; Earlier wait is kept; Turn ended just before the interrupt → `packages/session-pool/tests/server/interrupt.test.ts`
- Interrupt stops subagents; Token is refused after close; Stopping a pending session; Stopped session refuses Inputs; Replace moves unread Inputs; Replacement keeps the brief → `packages/session-pool/tests/server/lifecycle.test.ts`
- Open is idempotent per generation; Orchestrator is refused; Brief is stored bounded; Caller chooses the id → `packages/session-pool/tests/server/open.test.ts`
- Successor of a failed session keeps the brief; Pending session keeps its pack after a restart; Restart delivers unread Inputs once; Failed resume keeps Inputs; Successor stored before the starting session fails; Starting session fails without a successor → `packages/session-pool/tests/server/recovery.test.ts`
- A source without an answer opens nothing; Ensuring twice opens one session; A failed session is replaced; An unread context moves with the replacement; A read context is not sent again → `packages/session-pool/tests/server/shaping-sessions.test.ts`
- Main session carries the change brief → `tests/web/composition/main-session-request.test.ts`

**Existing scenarios whose test has another name**

- Bundled pack is installed and resolvable → `tests/web/composition/wire.test.ts`, "workflow packs: bundled pack, guard and pack skills"
- Approved Define gate lets a change leave define; Iteration cap raises a stored Stuck request → `tests/web/composition/requests.test.ts`, same name with the order appended
- Unit exit check is bound; Leaving plan locks the plan → `tests/web/composition/units.test.ts`, "Leaving plan locks the plan, then the unit exit check is bound"
- Revision of an open round → `packages/requests/tests/server/commands.test.ts`, "the asker revises an open round and request.revised is published"
- Failure text stays out of the outbox → `packages/requests/tests/server/input-effect.test.ts`, the `test.each` over throwing ports
- Stop while the agent is starting; Dispose while the agent is starting → `packages/session-pool/tests/server/silent-start.test.ts`
- Cut turn continues → `packages/session-pool/tests/server/cut-turn.test.ts`, one test per role
- The context is enqueued once → `packages/session-pool/tests/server/shaping-sessions.test.ts`, "ensuring twice opens one session"

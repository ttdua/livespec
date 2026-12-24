# Timelines and Live Sessions Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Ship the change, Shaping and session dialogs with live timelines and actions, and fix the session pool gaps they would expose.

**Architecture:** Package work comes first and stays additive: tool call detail, the wait after an interrupt, queue-driven delivery and a few read fields. In `apps/web` the dialog shell learns "live" kinds that share its one stream. A new `features/timelines` builds its view models with pure functions over one service, exposed through thin remote functions.

**Tech Stack:** Bun, TypeScript, Kysely/SQLite, ACP v1, SvelteKit 3 remote functions, Svelte 5, Valibot, `bun test`, e2e Army.

## Global Constraints

- Bun only; no new dependency. Skills: `coding-standards`, `ddd-standards`, `svelte-coding-standards`; `test-from-spec`, `e2e-army-testing` for journeys. TDD.
- Browser tests run with e2e Army only (`browser-tests`): every user action is an `agent.act` followed by an `expect`; a native call needs an entry in `tests/repo/native-actions.json`.
- Tests never live under `src/`: package tests in `packages/<name>/tests/`, web tests in `tests/web/<feature>/`, technical checks in `tests/e2e/*.check.ts`, journeys in `tests/journeys/`.
- `domain/` modules are pure: time, ids and secrets reach them as values.
- `*.remote.ts` exports only remote functions, every argument has a Valibot schema, and this change adds no `query.live`.
- No read per row. A list read makes a fixed number of module calls.
- Agent text, output and diffs render as plain text. No `{@html}`.
- Logs and span attributes hold ids, counts and codes only.
- A lint suppression in production code needs an owner-approved entry in `lint/exceptions.json`; ask first.
- Limits: 20 diffs per call; 8192 bytes per diff side (beginning kept) and of output (end kept); secrets shorter than 8 characters are not replaced; activity page 50 (the client gives no limit); thread page 30.
- Copy: `Pause`, `Resume`, `Interrupt`, `New session`, `Stop`, `Load older`, `Open chat`, `Waiting for you`, `None`, `expected`, `Replaced by a later iteration`, `Waits for your message`, `Cut to fit`.
- Related groups, in order. Change: `Spec delta`, `Units`, `Requests`, `Review`, `Sessions`, `Origin`, `Dependencies`, then Cost. Shaping: `Sources`, `Related issues`, `Findings`, `Sessions`, `Changes`.
- Tests wait on events or states, never on a fixed sleep (`tests/repo/test-determinism.test.ts`).

## Review Focus

- **Interrupt clicked while the agent hangs or while its turn is just ending.** The cancel goes out at once, no wait is left on an idle session. Owner: Task 4 (`interrupt.test.ts` "Unanswered steering request", "Turn ended just before the interrupt").
- **A secret split over two message chunks or printed by a command.** The stored row never holds a whole known secret, nor the rest of one whose start was redacted. Owner: Task 3 (`activity-detail.test.ts` "Secret in a message and a permission title").
- **A long session left open while the agent is busy.** No gap in the list, no unbounded reads, one refresh in flight. Owner: Task 7 (`activity-pages.test.ts` "Burst larger than a page") and (`refresh-gate.test.ts` "tokens during a refresh cause one more").
- **Double click on an action, or an action on an item that changed.** One command runs, the refusal shows its reason. Owner: Task 8 (`timeline-actions.test.ts`) and Task 13 ("Change closed meanwhile").
- **A change with odd history: abandoned before Start, a flow that cannot be read, a phase left out of the flow, a request without an origin, a dropped unit.** Every step still shows. Owner: Task 7 (`change-rows.test.ts` "odd histories keep every step").

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `FileDiff` | new | `{ readonly path: string; readonly oldText?: string; readonly newText: string }` | yes (`@livespec/contracts`) |
| `SessionUpdate` `tool-call` | modified | gains `readonly diffs?: readonly FileDiff[]; readonly output?: string` | yes |
| Event `session.state-changed` | new | `{ readonly sessionId: SessionId; readonly state: "pending" \| "starting" \| "idle" \| "running" \| "resting" \| "closed" \| "failed" } & ({ readonly changeId: ChangeId } \| { readonly shapingId: ShapingId })`, last in the catalog; also published with an unchanged state when a wait ends or the effort changes (deviation, approved by the owner 2026-12-24: the dialog shows both) | yes |
| `phaseEntryKey` (`@livespec/changes`) | new export | `(id: ChangeId, phase: Pick<PhasePosition, "phaseId" \| "iteration">) => string`, the idempotency key of a phase entry Input (deviation, approved by the owner 2026-12-24: the timeline had a second copy of the format) | yes |
| `ShapingStepEvent` | modified | gains `"progress"` | yes |
| `RequestRow` | modified | gains `origin: RequestOrigin; answer?: { optionId: string; label?: string; ownAnswer?: string; notes: string; at: Date }` | yes (`@livespec/requests`) |
| `OrchestratorService.listMessages` | modified | `opts` gains `thread?: ChatThread` | yes |
| `ChatStore.page` | modified | `opts` gains `thread?: ChatThread` | yes |
| `InputDelivery.deliver` | modified | `opts` gains `proceed?: (input: Input) => Promise<boolean>` | yes (`@livespec/inputs`) |
| `InputQueue.enqueue` | modified | gains `opts?: { inUnit?: (trx: Kysely<InputsDb>, input: Input) => Promise<void> }`, run only for a new Input | yes |
| `SessionRepository.saveTrigger` | modified | gains `trx?: Kysely<SessionsTables>`; the in-memory repository ignores it | yes |
| `AgentUpdate` `tool-call` | modified | gains `diffs: readonly FileDiff[]; output: string \| undefined` | no |
| `ToolDetail` | new | `{ diffs: readonly (FileDiff & { cut: boolean })[]; omittedDiffs: number; output?: { text: string; cut: boolean } }` | yes (`@livespec/session-pool`) |
| `ToolSummary` | new | `{ files: readonly { path: string; added: number; removed: number }[]; omittedDiffs: number; outputBytes: number; cut: boolean }`; counts come from the uncut text | yes |
| `toolDetail`, `toolSummary` | new | `(u: { diffs?; output? }, cwd: string) => ToolDetail \| undefined`; `(u, cwd) => ToolSummary \| undefined`; `undefined` when the call has neither | no |
| `lineDiff` | new | `lineDiff(oldText: string \| undefined, newText: string): readonly { kind: "same" \| "removed" \| "added"; text: string }[]`: the fewest removed and added lines, removed first in each hunk (deviation: the first version marked everything between the first and last change, so counts were too high); past about 700 changed lines only common leading and trailing lines are `same` | yes |
| `redactSecrets` | new | `redactSecrets(text: string, secrets: readonly string[]): string`: all secrets are matched against the original text and overlapping matches are replaced as one `[redacted]` (deviation, internal: longest first could leave the end of an overlapping secret). `secretForms(secrets, cwds)` drops values under 8 characters and adds the other forms of a secret path; a form under 8 characters is matched up to the end of its name | no |
| `ActivityRow` | modified | gains `summary?: ToolSummary` | yes |
| `SessionView` | modified | gains `projectId; subject: SessionSubject; generation: number \| null; taskId: string; phaseKind: PhaseKind \| null; endReason: string \| null; held: boolean` | yes |
| `SessionPool` | modified | gains `session(id): Promise<SessionView \| undefined>; latestActivity(id, q: { before?: number; limit: number }): Promise<readonly ActivityRow[]>; activityDetail(id, seq: number): Promise<ToolDetail \| undefined>` | yes |
| `SessionPoolDeps` | modified | gains `knownSecrets: () => readonly string[]` and `paths: { realpathOfDeepestExisting(path: string): Promise<string> }` (deviation, approved by the owner 2026-12-24: an agent names files under the resolved working directory, so diff paths stayed absolute behind a symlink) | yes |
| `SessionRecord` | modified | gains `holdAfter: number \| null` (deviation, public, approved by the owner 2026-12-23: `StatePatch` does not gain it, because a hold written with the state could overwrite a concurrent interrupt's); `SessionRepository` gains `setHold(id, after: number \| null)`, `restoreHold(id, written: number, previous: number \| null)`, `latestActivity`, `activityDetail`; `appendActivity(id, row, detail?: ToolDetail)` | yes |
| `SessionsTables` | modified (deviation, public, approved by the owner 2026-12-23) | same shape, a `type` instead of an `interface`: `$extendTables` needs its implicit index signature | yes |
| `heldInputs` | new | `heldInputs(holdAfter: number \| null, queued: readonly Pick<Input, "class" \| "position">[]): boolean` | no |
| `ShapingSessions.ensure` | modified | returns `Promise<"opened" \| "live" \| "none">` | yes |
| Migration `202701040002_sessions_detail_and_hold` | new | `session_activity.summary text null`, `session_activity.detail text null`, `sessions.hold_after integer null` | no |
| `DialogItemSource.version` | new (optional) | `version?(id: string): Promise<string \| null>` | no |
| `DialogKind.live` | new (optional) | `readonly live?: true` | no |
| `MainPanelProps` | modified | gains `latest: string \| null \| undefined` | no |
| `reloadRetryDelay` | new (deviation, internal) | `reloadRetryDelay(failures: number): number \| undefined`: 1000, 2000, 4000 ms, then `undefined` (`features/dialogs/domain/live-item.ts`); added in Task 6 fix round 1 because a failed reload of an item's last version was never retried | no |
| `activeWatches` | new | `activeWatches(): readonly ReturnType<typeof watchItems>[]` (`features/dialogs/index.ts`) | no |
| `TimelineRef` | new | `{ kind: "change" \| "shaping"; id: string }` | no |
| `TimelineRow` | new | `{ key: string; kind: "phase" \| "event" \| "request" \| "review" \| "shaping"; title: string; iteration?: number; outcome?: "current" \| "done" \| "returned" \| "stopped"; note?: string; actor: "you" \| "agent" \| "livespec"; at: string; waiting: boolean; sessionId?: string; reference?: string; final: boolean; children: readonly TimelineRow[]; units: readonly UnitLine[] }` | no (remote payload) |
| `UnitLine` | new | `{ unitId: string; name: string; status?: UnitStatus \| "dropped"; waitsFor: readonly string[]; steps: readonly UnitStep[] }` (deviation, internal: `status` and a non-empty `waitsFor` only on the current phase row, and `dropped` everywhere, because an earlier row keeps its content) | no |
| `UnitStep` | new | `{ key: string; name: "implement" \| "retry" \| "fix" \| "review" \| "re-review"; persona?: string; outcome: "running" \| "green" \| "red" \| "clean" \| "findings" \| "stopped" \| "cancelled"; at: string; sessionId?: string; final: boolean }` (deviation, internal: `stopped` is a start that did not finish in its phase iteration; a late finish is its own step in the later row) | no |
| `TimelineView` | new | `{ version: string; rows: readonly TimelineRow[]; expected: readonly { phaseId: string; label: string }[] }` | no |
| `RowDetail`, `DetailBlock` | new | `{ brief; report; documents }`, each `readonly DetailBlock[]`; block: `{ kind: "text"; text } \| { kind: "output"; text; cut } \| { kind: "list"; items: readonly string[] } \| { kind: "references"; items: readonly { label; ref?; itemKind? }[] } \| { kind: "replaced" }` | no |
| `changeRows`, `rowDetail`, `shapingRowDetail` | new (deviation, internal) | `changeRows(facts)` without `now`; `rowDetail(key, facts, extras: RowExtras)` with `RowExtras { inputs; delta; living; names }`, `inputs` of every main session of the change; `shapingRowDetail(key, facts)` apart, because its facts differ | no |
| `retryDelay` | moved (deviation, internal) | `reloadRetryDelay` of `features/dialogs/domain/live-item.ts` moves to `lib/shared/domain/retry-delay.ts`; `createRefreshGate(run, after)` uses it, `after(ms, f): () => void` being the caller's timer | no |
| `ChangeBody`, `ShapingBody`, `SessionBody` | new | `{ projectId; status; reasons: readonly string[]; actions: readonly ActionId[]; groups: readonly RelatedGroup[] }`; Shaping adds `findings: { seq; claim; status; evidence: readonly string[] }[]` and `outcome?: { kind: "approved"; changes: readonly { label; ref }[]; noChangeReason? } \| { kind: "declined"; reason }` (shapes settled in Task 8); session has `{ projectId; label; role; state; agent?; model?; effort?; startedAt; endedAt?; held; canStop; groups }`. Valibot schemas in `schemas/`, as `spec-body.schema.ts` | no |
| `timelineStepId`, `parseTimelineStepId` | new (deviation, internal) | build and parse the `timeline-step` dialog item id `<change\|shaping>~<subject id>~<row key>` | no |
| `RelatedGroup` | new | `{ id: string; label: string; items: readonly ({ kind: "dialog"; ref: DialogRef; title; state; note? } \| { kind: "reference"; ref?: string; label; itemKind?: string; note? })[] }` (deviation, internal: no `ref` for a spec item the delta adds, which no index knows yet; it shows as text; `itemKind` is the kind of a spec item in words) | no |
| `ActionId` | new | `"pause" \| "resume" \| "interrupt" \| "new-session"` | no |
| `TimelineStamps` | new | `{ change(id, projectId): string; shaping(id, projectId): string; session(id, projectId): string; activity(id: SessionId): number; watch(ref: DialogRef, onChange): () => void; dispose(): void }` by `createTimelineStamps(bus, epoch)` | no |
| `ActivityPage` | new | `{ version: number; rows: readonly { seq: number; kind: ActivityRow["kind"]; text: string; at: string; summary?: ToolSummary }[]; hasOlder: boolean }`, ascending | no |
| `ActivityDetailView` | new | `{ files: readonly { path: string; cut: boolean; lines: ReturnType<typeof lineDiff> }[]; omittedDiffs: number; output?: { text: string; cut: boolean } }` | no |
| `InputView` | new | `{ id: string; class: InputClass; firstLine: string; text: string; state: InputState; ackLine?: string; at: string }` | no |
| `ThreadPage` | new | `{ messages: readonly { id: string; author: "you" \| "orchestrator"; text: string; at: string }[]; next?: string }`, oldest first | no |
| `createMutationCover` | moved | from `features/chat/domain/mutation-cover.ts` to `lib/shared/domain/mutation-cover.ts`; takes an optional timer and covers for at most 10 s; `features/dialogs` exports `dialogMutations = createMutationCover<void>(...)`, keyed `"stack"` | no |
| `useActivity`, `useThread`, `useSessionInputs` | new (deviation, internal) | take `{ version, latest }`: their data carries no live version of its own; `getThread` answers 400 for an invalid cursor; `itemPage` takes any string as id, so a malformed one answers 404 | no |
| `TimelineService` | new | `item(ref: DialogRef): Promise<ItemView \| null>; version(ref): Promise<string \| null>; timeline(ref: TimelineRef): Async<TimelineView, "not-found">; detail(id: string): Promise<ItemView \| null>; activity(id, before?): Async<ActivityPage, "not-found">; activityDetail(id, seq): Async<ActivityDetailView, "not-found">; inputs(id): Async<readonly InputView[], "not-found">; thread(shapingId, cursor?): Async<ThreadPage, "not-found" \| "invalid-cursor">` | no |
| `TimelineActions` | new | `run(ref: TimelineRef, action: ActionId): Async<void, "not-found" \| "refused">; stop(sessionId): Async<TimelineRef, "not-found" \| "refused">` | no |
| Remote functions | new | `getTimeline(ref)`, `getActivity({ sessionId, before? })`, `getActivityDetail({ sessionId, seq })`, `getSessionInputs(sessionId)`, `getThread({ shapingId, cursor? })`, `itemPage({ projectId, kind, id })` as `query`; `runTimelineAction({ kind, id, action })`, `stopSession({ sessionId })` as `command` | no |
| `TimelinesToken`, `TimelineActionsToken`, `TimelineStampsToken` | new | DI tokens | no |
| `UiAdapters` | modified | gains `agentSessions?: AcpAgentSessions; decorateTimelineService?: (s: TimelineService) => TimelineService; agentSandbox?: AgentSandbox; sessionScratch?: SessionScratch` (deviation, internal: the last two let the dev fixture replace `main`'s read-only locks) | no |
| Fixture `seedTimeline` | new | `seedTimeline({ scenario }) → { projectId: string; ids: Record<string, string> }`; scenarios in Task 12 | no (dev only) |
| Fixture `driveSession`, `driveChange`, `driveShaping`, `timelineCalls` | new | `driveSession({ sessionId, updates })` with kinds `message`, `tool-call`, `start-turn`, `finish-turn`, `acknowledge`; `driveChange({ changeId, to: "next-phase" \| "merge" })`; `driveShaping({ shapingId, progress: string })`; `timelineCalls() → { reads: number; versions: number }` | no (dev only) |

---

## Task 1: Contracts and events — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/ports/agent-session/port.ts`, `packages/contracts/src/events/catalog.ts`, `packages/orchestrator/src/server/event-routing.ts`, `packages/usage/src/store/facts-projector.ts`, `packages/shapings/src/domain/records.ts`
- Test: `packages/contracts/tests/ports/agent-session/fake.test.ts`, `packages/contracts/tests/events/catalog.test.ts`, `packages/shapings/tests/server/commands.test.ts`, `packages/shapings/tests/domain/records.test.ts`

- [ ] **Step 1:** Write the failing tests `"Tool call update carries its diff"` (both updates arrive unchanged), `"Session state event"` (one sample per subject) and change `"Catalog is closed and complete"` to 50 types ending with `session.state-changed`. Run `bun test packages/contracts`. Expect FAIL.
- [ ] **Step 2:** Add the types. Put `session.state-changed` in the "not followed" list of `event-routing.ts` and in the ignored cases of `facts-projector.ts`. Run `bun test packages/contracts packages/orchestrator packages/usage` and `task lint:types`. Expect PASS.
- [ ] **Step 3:** Change `"Progress during review"` to expect one `shaping.step-recorded` event with step `progress`. Expect FAIL, then return that event from `decideRecordProgress`. Run `bun test packages/shapings`. Expect PASS.
- [ ] **Step 4:** Commit `feat(contracts): tool call diffs, session state event and shaping progress event`.

---

## Task 2: Module reads — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/requests/src/server/reads.ts`; `packages/orchestrator/src/{ports.ts,server/list.ts,server/orchestrator-service.ts,store/chat-repository.ts}`, `packages/orchestrator/tests/testing/{memory-repository.ts,repository-contract.ts}`; `packages/inputs/src/server/{deliver.ts,input-delivery.ts,enqueue.ts,input-queue.ts}`; the casts of `RequestRow` samples in `tests/web/chat/chat.service.test.ts` if they no longer type-check
- Test: `packages/requests/tests/server/reads.test.ts`, `packages/orchestrator/tests/server/list.test.ts`, `packages/inputs/tests/server/{input-delivery,input-queue}.test.ts`

- [ ] **Step 1:** Tests `"Rows carry origin and answer"` and `"Own answer in a row"`. `label` is the chosen option's label and is absent for an own answer. Implement in `rowOf`. Run `bun test packages/requests`. Expect PASS.
- [ ] **Step 2:** Add `"page of one thread"` to the chat store contract suite and `"Messages of one thread"` to `list.test.ts`; assert that `"Fixed number of queries"` still holds with a thread. The SQLite store filters on `thread_kind` and `thread_id`. Run `bun test packages/orchestrator`. Expect PASS.
- [ ] **Step 3:** Test `"Check stops the batch"`. `deliverBatch` awaits `proceed(input)` before each `port.deliver` and returns what it delivered so far. Then `"Caller's write commits with the Input"`: `enqueue` runs `inUnit(uow.trx, input)` after a new insert, inside its transaction. Run `bun test packages/inputs`. Expect PASS.
- [ ] **Step 4:** Commit `feat(requests,orchestrator,inputs): reads and delivery check for the timelines`.

---

## Task 3: Tool call detail — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/session-pool/src/domain/{tool-detail.ts,line-diff.ts,redact.ts}`, `packages/session-pool/src/server/session-secrets.ts`
- Modify: `packages/session-pool/src/acp/{protocol.ts,updates.ts,session-runtime.ts,v1/decode.ts}`, `src/domain/{activity.ts,values.ts}`, `src/server/{activity-log.ts,live-sessions.ts,launch.ts,recovery.ts,watch.ts,assemble.ts,deps.ts,reads.ts,pool.ts,index.ts}`, `src/store/{migrations.ts,schema.ts,rows.ts,records.ts,session-repository.ts}`, `src/index.ts`, `packages/session-pool/tests/{fakes/session-repository.ts,testing/repository-contract.ts,testing/testbed.ts}`, `apps/web/src/lib/server/composition/wire-sessions.ts`
- Test: `packages/session-pool/tests/acp/updates.test.ts`, `tests/acp/turns.test.ts`, `tests/domain/{tool-detail,line-diff,redact}.test.ts`, `tests/server/{activity-detail,reads}.test.ts`, `tests/store/migrations.test.ts`, `tests/web/composition/{sessions,compose}.test.ts`

- [ ] **Step 1:** ACP tests `"Diff and output are mapped"` and `"Failed call reports no diff"` over the fake ACP agent. Rename `ToolTitles` to `ToolCalls`: per call id it keeps title, last non-empty diffs and last non-empty output, and forgets the call when it ends. `agentUpdateOf` maps `content` entries of type `diff` (`null` old text becomes absent) and text blocks joined with a newline. Run `bun test packages/session-pool/tests/acp`. Expect PASS.
- [ ] **Step 2:** Domain tests:
  - `toolDetail`: `/w/src/a.ts` with cwd `/w` becomes `src/a.ts`, and `/other/a.ts` stays absolute; 20,000 bytes of output keep the last 8,192; 25 diffs keep 20 with `omittedDiffs: 5`; a cut never splits a UTF-8 character.
  - `lineDiff("a\nb\nc", "a\nx\ny\nc")` → same `a`, removed `b`, added `x`, `y`, same `c`; no old text → all added; equal texts → all same.
  - `redactSecrets`: the longer of two overlapping secrets wins; `true` is not replaced.
- [ ] **Step 3:** Implement the three modules. Run `bun test packages/session-pool/tests/domain`. Expect PASS.
- [ ] **Step 4:** Extend the repository contract suite: a row stored with summary and detail pages with its summary only; `activityDetail` returns the detail, `undefined` for a row without one; `latestActivity` returns `4, 5` then `2, 3` (`"Newest rows first page"`). Add the migration test `"Older rows have no detail"`. Add `"a database with every shipped migration takes the new one"` to `tests/web/composition/compose.test.ts`: migrate with every module `composeApp` uses (the orchestrator's included) minus the new entry, then with it; this fails for a name that sorts too early. The upgrade tests "before the units migrations" and "before the reviews migrations" there now apply the sessions migrations without the new entry. Implement the migration `202701040002_sessions_detail_and_hold` and both repositories. Pages and `lastActivity` select named columns, never `detail`.
- [ ] **Step 5:** Pool tests in `activity-detail.test.ts`: `"Edited file is stored with its diff"`, `"Long output keeps its end"`, `"Many diffs are bounded"`, `"Secret in a command's output"`, `"Secret in a message and a permission title"`, `"Secret known after the launch"`, `"Short values are left alone"`; `"Detail is read by row"` in `reads.test.ts`. The testbed gains `knownSecrets`.
- [ ] **Step 6:** `sessionSecrets(request: CreateSessionRequest): readonly string[]` collects stdio `env` values and HTTP header values with and without `Bearer `. Launch and resume hand them to `watchSession`, which keeps them in `LiveSession`. `appendUpdate` joins them with `deps.knownSecrets()`, read for each row, redacts first, then builds summary and detail; for a merged message it redacts the joined text. Warnings written during a launch use the same path.
- [ ] **Step 7:** `poolOf` passes `knownSecrets: a.knownSecrets`; composition test `"Forge token is redacted"`. Run `bun test packages/session-pool tests/web/composition` and `task lint:types`. Expect PASS. Commit `feat(session-pool): store bounded, redacted tool call detail`.

---

## Task 4: Interrupt and delivery — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Very Hard
**Blocked by:** Task 1, Task 2, Task 3

**Files:**
- Create: `packages/session-pool/src/domain/hold.ts`, `packages/session-pool/src/server/{interrupt.ts,queued-events.ts}`
- Modify: `packages/session-pool/src/acp/turns.ts`, `src/server/{state.ts,open.ts,reopen.ts,recovery.ts,ending.ts,events.ts,lifecycle.ts,delivery.ts,wake.ts,enqueue.ts,pool.ts,deps.ts}`, `src/store/{records.ts,rows.ts,session-repository.ts}`, `packages/session-pool/tests/{fakes/session-repository.ts,testing/repository-contract.ts}`
- Test: `packages/session-pool/tests/acp/turns.test.ts`, `tests/domain/hold.test.ts`, `tests/server/{interrupt,queued-events,lifecycle,updates,recovery,milestones}.test.ts`

**Interfaces:**
- Consumes: `deliver(..., { proceed })`, `session.state-changed`, the `hold_after` column (Tasks 1 to 3).

- [ ] **Step 1:** Test `"Turn start and end publish the state"`: `pending, starting, idle, running, idle`. `moveTo` publishes after its write. `openSession` and `reopen` publish `pending` when a row was added, before `requestLaunch`. `resumeOne` writes through a new `resumed(core, rec)` in `state.ts` that also publishes. Assert a `failed` and a `closed` session too. Nothing else may call `repo.setState`.
- [ ] **Step 2:** `turns.test.ts`: `"Agent finishes as the cancel arrives"`, `"Late steering answer"`, `"Late injected answer"`, `"Instruction during the ending turn"`; `"Held Input survives an interrupt"` still passes. `SessionTurns` gets `#interrupted`, set by `interrupt()` while running, cleared by `#start` and when `cancel()` throws. When set, `#run` ends with `interrupted` after the prompt returns, and `#accept` puts an Input that was not taken into the inbox, returns `steered` and starts nothing.
- [ ] **Step 3:** `hold.test.ts` for `heldInputs`: `null` → false; `hold 5` with a `signal` at 6 → true; an `instruction` at 5 → true; at 6 → false; an `answer` at 6 → false; nothing queued → true.
- [ ] **Step 4:** `interrupt.test.ts`, one test per scenario of "Waiting after an interrupt", "Scope of the wait" and "Unanswered steering request" (a port whose `deliver` stays pending), including `"Second Input of a wake hangs"` and `"Earlier wait is kept"`. Add `"an answer enqueued during a hung steering request is stored"`. Expect FAIL: the first one reproduces the confirmed bug.
- [ ] **Step 5:** Move `interruptSession` to `interrupt.ts`:
  - It runs outside the session's serial chain, on a second `createSessionSerial()` used only by interrupts, so two interrupts of one session never overlap. Order: find the row; not `starting`, `idle` or `running` → done; for a `main` session keep `previous = rec.holdAfter` and `setHold(highest position of its queued and delivered Inputs, else 0)`; `port.state`; not running → `restoreHold(id, written, previous)`, `void scheduleDelivery`, done; `port.interrupt`; failure → the same restore, `unavailable`. The interrupt chain ends here. Then, outside it, stop the running subagents, all at once and without awaiting them (owner decision 2026-12-23): a stop waits for the subagent's own chain, which a hung agent can hold. Test `"a second interrupt is sent while a subagent's stop hangs"`.
  - `restoreHold` writes only while `hold_after` still holds the value this interrupt wrote, in one statement. Tests: `"two interrupts at once leave no wait on an idle session"`, `"an instruction released during an interrupt keeps the session released"`.
  - The stored state is not asked: it can lag behind the agent.
  - A wake hands over its first Input only: `proceed` answers no after it, so the wake check still sees the whole batch (a `notice` before an `answer` still wakes). Only when something was delivered is the next delivery scheduled, so a refusing port causes no loop. Tests: `"a notice before an answer wakes the session"`, `"a refusing port is not retried in a loop"`. The chain applies `turn-started` in between, so the row reads `running` before a second Input is steered. `"Second Input of a wake hangs"` also asserts the stored state `running`, which the dialog's `Interrupt` depends on.
  - `scheduleDelivery` with a hold: `running` → nothing; `idle` → nothing while `heldInputs`, else clear the hold and go on. `serveWake` makes the same check and answers `dropped`.
  - `deliverNow` passes `proceed: async (input) => checked.has(input.id) && (await repo.find(id))?.holdAfter === null`, with `checked` the ids of the queued Inputs it looked up for milestones. An Input refused this way has its own delivery scheduled by its event.
  - A `reopen`ed row starts with `null`.
- [ ] **Step 6:** `queued-events.test.ts`, one test per scenario of "Inputs stored through the queue are delivered". Subscribe to `input.queued` in `createSessionPool`: unknown session → nothing; otherwise `void scheduleDelivery(core, id)`; unsubscribe on dispose. `enqueueInput` passes `inUnit: (trx, input) => repo.saveTrigger({ ... }, trx.$extendTables<SessionsTables>())` and stays outside the chain; `scheduleDelivery` is awaited afterwards, as today. The bus awaits its handlers, so the subscriber must not return the delivery's promise.
- [ ] **Step 7:** Run `bun test packages/session-pool tests/web/composition` three times and `task lint`. Expect PASS each time; watch "A wake overlapping a late scheduleDelivery" in `faults.test.ts`, whose second Input now arrives in a later step. Commit `fix(session-pool): wait after an interrupt and deliver queued Inputs`.

---

## Task 5: Session reads and ensure result — implements 5

**Covers:** 5.1, 5.2
**Difficulty:** Easy
**Blocked by:** Task 4

**Files:**
- Modify: `packages/session-pool/src/server/{reads.ts,pool.ts,deps.ts,shaping-sessions.ts,index.ts}`, `apps/web/src/lib/server/composition/wire-shaping-sessions.ts`
- Test: `packages/session-pool/tests/server/{reads,shaping-sessions}.test.ts`, `tests/web/composition/shaping-sessions.test.ts`

- [ ] **Step 1:** Test `"One session is read"`, and that `listSessions` returns the same fields. Implement `session(id)` and one shared `viewOf(record)`; `held` is `holdAfter !== null` on a live session and false on an ended one, whose hold is never cleared.
- [ ] **Step 2:** Test `"Ensure reports what it did"`: `opened`, `live`, `none` (declined Shaping, failure cap without a retry, refused open). The event handlers in `wire-shaping-sessions.ts` ignore the result.
- [ ] **Step 3:** Run `bun test packages/session-pool tests/web/composition` and `task lint:types`. Expect PASS. Commit `feat(session-pool): session read and ensure result`.

---

## Task 6: Dialog shell live kinds — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/features/dialogs/domain/live-item.ts`, `apps/web/src/lib/features/dialogs/hooks/dialog-mutations.ts`, `apps/web/src/lib/shared/domain/mutation-cover.ts` (moved from `features/chat/domain/`), `apps/web/src/lib/features/dev-fixture/components/FixtureLiveMain.svelte`, `apps/web/src/lib/features/dev-fixture/server/fixture-live-source.ts`
- Modify: `apps/web/src/lib/features/dialogs/{dialog-kind.ts,index.ts,server/item-source.ts,server/item.service.ts,hooks/use-dialog-item.svelte.ts,hooks/use-stack-versions.svelte.ts,components/DialogFrame.svelte,components/RelatedRow.svelte,components/RelatedPanel.svelte}`, `apps/web/src/lib/features/dev-fixture/{index.ts,server/handles.ts}`, `apps/web/src/dev/extensions.ts`, `apps/web/src/lib/features/chat/hooks/chat-mutations.ts`; move `tests/web/chat/mutation-cover.test.ts` to `tests/web/shared/`
- Test: `tests/web/dialogs/{item.service,live-item}.test.ts`, `tests/web/dev-fixture/dev-adapters.test.ts`

- [ ] **Step 1:** Test `"Version read without loading"`: a source with `version` yields the new version and its `load` count stays 0. `stackVersions` uses `source.version?.(id)` and falls back to `load`.
- [ ] **Step 2:** Test the pure `liveStep({ live, rendered, latest, tried, busy })` → `"none" | "reload"`, where `tried` is the last `latest` a reload ran for and `busy` means loading or covered by a mutation: a non-live kind never reloads; `tried === latest` → none (`"item newer than the stream"`); `latest` undefined → none; differing → reload; `busy` → none; `null` latest with a rendered item → reload.
- [ ] **Step 3:** `useDialogItem(ref, latest, live)` reloads in an `$effect` by `liveStep`, one at a time, and checks again after a reload and when `dialogMutations` releases. `stale` stays false for a live kind. `DialogFrame` passes `latest` to `Main` and `Related`.
- [ ] **Step 4:** `RelatedRow` renders the button only when `dialogKind(row.ref.kind)` exists, else a `span` with the same content. Export `activeWatches` built from `currentWatchArgs`.
- [ ] **Step 5:** `fixture-live` shows its item's value and `latest`; its source implements `version`. Run `bun test tests/web/dialogs tests/web/dev-fixture`, the Svelte autofixer on the changed components and `task lint`. Expect PASS. Commit `feat(web): dialog kinds that follow live data`.

---

## Task 7: Timeline domain — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3, Task 5

**Files:**
- Create: `apps/web/src/lib/shared/domain/{since.ts,phase-label.ts}`, `apps/web/src/lib/features/timelines/domain/{types.ts,row-keys.ts,change-rows.ts,unit-lines.ts,shaping-rows.ts,expected.ts,row-detail.ts,session-label.ts,related.ts,actions.ts,activity-pages.ts,refresh-gate.ts}`, `apps/web/src/lib/features/timelines/domain.ts`
- Modify: `apps/web/src/lib/features/board/domain/{format.ts,phase-order.ts,change-groups.ts}`, `apps/web/src/lib/features/board/components/BoardRow.svelte`, `tests/web/board/{format,phase-order}.test.ts`
- Test: `tests/web/timelines/{change-rows,unit-lines,shaping-rows,row-detail,session-label,related,actions,activity-pages,refresh-gate}.test.ts`

**Interfaces:**
- Produces: `changeRows(input: ChangeFacts): TimelineView["rows"]` with `ChangeFacts = { change; steps; units: UnitsView; rounds: readonly RoundView[]; requests: readonly RequestRow[]; attempts; sessions: readonly SessionFacts[] }` (the last two, deviation, internal: they name the session of a unit the fix loop builds); `unitLines(facts, window): readonly UnitLine[]`; `expectedPhases(flow: PinnedFlow | undefined, change)`; `shapingRows(detail, steps, requests)`; `rowDetail(key, facts, extras): RowDetail | undefined`; `parseRowKey(raw)`; `sessionLabel(view, units, rounds, surveys): string`; `changeActions(change, main: SessionView | undefined): readonly ActionId[]`; `shapingActions(shaping, sessions)`; `canStop(view)`; `mergeActivity(loaded, newest): { rows; reset: boolean }`.

- [ ] **Step 1:** Move `formatSince` and `phaseLabel` with their tests; board tests stay green.
- [ ] **Step 2:** `change-rows.test.ts`:
  - `"Loop shows as new rows"`: titles `Define, Plan, Build, Define (2), Plan (2)`, outcomes `done, done, returned, done, current`, the reason as note of `Define (2)`.
  - `"Abandoned change"`, `"No expected steps outside a running flow"`, `"Own answer is shown"`, `"Open question marks its row"` (both rows `waiting`).
  - `"odd histories keep every step"`: abandoned before Start; flow `undefined`; a phase id not in the flow; a request without an origin on a not-started change goes under the last row.
  - Every step kind has a title: `Created`, `Context amended`, `Started`, `Session opened`, `New session`, `Waiting for a dependency`, `Paused`, `Resumed`, `Interrupted`, `Priority changed`, `Dependencies changed`, `Stuck`, `Abandoned`, `Merged`.
- [ ] **Step 3:** `unit-lines.test.ts`: `"Unit line expands to its steps"`, `"Two personas review a unit"`, `"Steps stay with their build iteration"`, `"Blocked unit is listed"`, `"dropped unit is marked"`, and a review opened in a `review` phase nests under that phase row. A start receipt and its finish are one step with outcome `running`, `green` or `red`.
- [ ] **Step 4:** `shaping-rows.test.ts`: `"Request-changes round is a new row"`; every `ShapingStepKind` has a title; `progress` shows its text.
- [ ] **Step 5:** `row-detail.test.ts`: `"Red unit step shows its output"`, `"Merge conflict is the reason"`, a red change run, `"Review row shows its findings"`, `"Earlier define row"`, `"Row without data"`, a phase entry found among several main sessions' Inputs, an unknown key → `undefined`.
- [ ] **Step 6:** `session-label.test.ts` `"Labels of sessions"`; `related.test.ts` `"Related items are grouped"` and `"empty groups are kept"`; `actions.test.ts` for each row of the brainstorm's Actions table, including paused, not started, closed, a queued Shaping and one with a pending session; `canStop` false for `main`, `shaping` and ended sessions.
- [ ] **Step 7:** `activity-pages.test.ts`: overlap appends and replaces the last row's text; `"Burst larger than a page"` (loaded 71 to 120, newest 151 to 200 → only the newest, `reset: true`); adjacency without overlap (loaded to 100, newest from 101) also resets; an empty session. `refresh-gate.test.ts`: `createRefreshGate(run)`; `"tokens during a refresh cause one more"`; `"the same token refreshes once"`; a failed refresh runs again on the next token.
- [ ] **Step 8:** Run `bun test tests/web/timelines tests/web/board`. Expect PASS. Commit `feat(web): timeline domain`.

---

## Task 8: Timeline service and wiring — implements 8

**Covers:** 8.1, 8.2, 8.3, 8.4, 8.5
**Difficulty:** Hard
**Blocked by:** Task 6, Task 7

**Files:**
- Create: `apps/web/src/lib/features/timelines/server/{timeline-stamps.ts,timeline-facts.ts,timeline.service.ts,session-reads.ts,timeline-actions.ts,item-sources.ts}`, `apps/web/src/lib/server/composition/wire-timelines.ts`
- Modify: `apps/web/src/lib/server/composition/{tokens.ts,wire.ts,compose.ts}`
- Test: `tests/web/timelines/{timeline-stamps,timeline.service,session-reads,timeline-actions,item-sources}.test.ts`, `tests/web/composition/timelines.test.ts`

- [ ] **Step 1:** `timeline-stamps.test.ts`: a table over design D2 (each listed event bumps its counter); another project's events leave the version unchanged; `watch(ref, onChange)` subscribes synchronously; `verify.output` bumps nothing; a stream's re-read after an event sees the bumped stamp; `dispose` unsubscribes.
- [ ] **Step 2:** `timeline.service.test.ts` over the modules' in-memory services (reuse the imports of `tests/web/chat/chat.service.test.ts`):
  - The view's `version` is read before the data.
  - Small and large data sets (3 steps and 1 unit; 60 steps, 20 units, 40 reviews, 10 sessions) make the same calls: per change read one each of `changes.get`, `changes.timeline`, `changes.listChanges` (status and dependents come from it), `units.listUnits`, `reviews.listFindings`, `requests.listByItem`, `docs.delta`, `docs.living`, `packs.flows`, `pool.listSessions`, `scouts.listBySubject`, `shapings.changeIssues`, `shapings.listShapings`.
  - Unknown and malformed ids → `null` or `not-found`.
  - `"Labels of sessions"` through the item.
- [ ] **Step 3:** `session-reads.test.ts`: activity page of 50 with `older`; `activityDetail` as `lineDiff` lines; Inputs with first line and full text; thread oldest first with a cursor; nothing calls the agent port.
- [ ] **Step 4:** `timeline-actions.test.ts`: `"Interrupt without a running turn"` (no `interrupted` row), `"Missing main session is opened"`, `"Shaping with a live session"`, `"Main session cannot be stopped"`, stopping an ended session succeeds, `"Unknown item"`, a merged change refuses `pause` with the service's message, and `none` from `ensure` is a refusal.
- [ ] **Step 5:** Implement. `run("interrupt")` reads the main session and refuses unless `running`. `run("new-session")` follows design D10. Split reads, sessions and actions as listed; no file holds two of them.
- [ ] **Step 6:** Item sources: `load` → `service.item`, `version` → stamps (`null` when the item is gone), `watch` → `stamps.watch`. `timeline-step` has `load` only and an empty `watch`.
- [ ] **Step 7:** `bindTimelines` after `bindChat`; `startTimelines` right after `startChat`; the sources join the `DialogItemSourcesToken` map; `composeApp` passes the two `UiAdapters` seams. Composition test `"Timelines resolve"`.
- [ ] **Step 8:** Run `bun test tests/web tests/repo` and `task lint`. Expect PASS. Commit `feat(web): timeline service, actions and wiring`.

---

## Task 9: Remote functions and hooks — implements 9

**Covers:** 9.1, 9.2
**Difficulty:** Hard
**Blocked by:** Task 8

**Files (under `apps/web/src/lib/features/timelines/`):**
- Create: `schemas/{timeline.schema.ts,body.schema.ts}`, `remote/timelines.remote.ts`, `hooks/{use-timeline,use-row-detail,use-activity,use-activity-detail,use-session-inputs,use-thread,use-timeline-actions,use-item-page}.svelte.ts`
- Test: `tests/web/timelines/timeline.schema.test.ts`

- [ ] **Step 1:** Schema tests: id as in `board-action.schema.ts`; `before` and `seq` integers ≥ 1; unknown action, extra keys and a malformed id refused.
- [ ] **Step 2:** Remote functions. `query`s map `not-found` to 404. `runTimelineAction` runs the action, maps `refused` to 409 with the message, then `getTimeline(ref).set(...)`, `getItem(ref).refresh()` and `requested(watchItems, WATCH_LIMIT).reconnectAll()` with `WATCH_LIMIT = 4`. `stopSession` does the same for the session's item and its subject's timeline. `itemPage` checks that the item belongs to the project (else 404), then `redirect(307, "/projects/<id>?d=change:<id>")` or `/projects/<id>/shapings?d=shaping:<id>`.
- [ ] **Step 3:** Hooks. `useTimeline(ref, latest)` refreshes through `createRefreshGate` when `latest` differs from `view.version`. `useActivity` keeps loaded rows with `mergeActivity`, `loadOlder()` pages back. `useRowDetail` refreshes on a token only while its row is not `final`, and once more when `final` turns true: the update that ends a row brings its report. `useTimelineActions` keeps one running action, runs it inside `dialogMutations.run("stack", ...)`, passes `...activeWatches()` to `.updates(...)`, and exposes `running` and `refusal`. `useTimeline` refreshes nothing while covered and compares versions on release.
- [ ] **Step 4:** Run the Svelte autofixer on every hook, `task lint`, `bun test tests/web tests/repo`. Expect PASS. Commit `feat(web): timeline remote functions and hooks`.

---

## Task 10: Change and Shaping dialogs — implements 10

**Covers:** 10.1, 10.2, 10.3
**Difficulty:** Hard
**Blocked by:** Task 9

**Files (under `apps/web/src/lib/features/timelines/`):**
- Create: `index.ts`, `kinds.ts`, `components/{Timeline,TimelineRow,UnitLine,RowDetail,DetailBlocks,ActionBar,ConfirmButton,TimelineRelated,ChangeMain,ShapingMain,ShapingFindings,ShapingThread}.svelte`
- Modify: `apps/web/src/routes/dialog-kinds.ts`, `apps/web/src/hooks.server.ts`

- [ ] **Step 1:** Shared parts, as in the brainstorm sketch. Rows are `button[aria-expanded]`; expanded keys live in a `SvelteSet` of the main panel; expected rows are a muted list item with the text `expected`; `ConfirmButton` asks inline, without a new dialog, and for a paused change says the session starts after `Resume`.
- [ ] **Step 2:** `ChangeMain` and `TimelineRelated`, which ends with `CostGroup` for a change. Kind `change`: `live: true`, `groups: []`, own `Related`.
- [ ] **Step 3:** `ShapingMain` with findings, outcome and `ShapingThread` (`Open chat` through `openOrReturn`, no message box). Kind `shaping`, same options.
- [ ] **Step 4:** Remove the temporary import of `timelines.remote.ts` from `hooks.server.ts` (added in Task 9): the registered kinds reach the remote file now. Run the Svelte autofixer on every component, `bun ~/.agents/skills/svelte-coding-standards/scripts/check-structure.ts .`, `task lint`, `task build:web`. Expect PASS. Commit `feat(web): change and shaping dialogs`.

---

## Task 11: Session dialog and entry points — implements 11

**Covers:** 11.1, 11.2, 11.3
**Difficulty:** Normal
**Blocked by:** Task 10

**Files:**
- Create (under `apps/web/src/lib/features/timelines/`): `components/{SessionMain,SessionHeader,Activity,ActivityRow,ToolDetail,SessionInputs}.svelte`; `apps/web/src/lib/features/board/domain/row-href.ts`
- Modify: `apps/web/src/lib/features/timelines/kinds.ts`, `apps/web/src/routes/projects/[project]/{changes/[change],shapings/[shaping]}/+page.svelte`, `apps/web/src/lib/features/board/components/BoardRow.svelte`, `apps/web/src/lib/features/references/domain/dialog-of.ts`; delete `features/shell/components/ViewPlaceholder.svelte` when nothing imports it
- Test: `tests/web/board/row-href.test.ts`, `tests/web/references/dialog-of.test.ts`

- [ ] **Step 1:** `dialog-of.test.ts`: a `session` reference maps to `session:<id>` when that kind is registered. `row-href.test.ts`: `rowHref(projectId, row)` for both row kinds.
- [ ] **Step 2:** Session components. `ToolDetail` loads on unfold and renders `lineDiff` lines with `+` and `-` markers and a text label for screen readers. Kind `session`: `live: true`, `fill: true`, own `Related`.
- [ ] **Step 3:** In `BoardRow` a plain left click calls `dialogs.open` and prevents the navigation; a modified click keeps the browser's behaviour. The two routes await `useItemPage` at the top level, without a boundary, as `routes/projects/[project]/+layout.svelte` does: inside a `pending` boundary the server would answer 200 before the query runs.
- [ ] **Step 4:** Run the Svelte autofixer, `check-structure.ts`, `task lint`, `bun test tests/web tests/repo`, `task build:web`. Expect PASS. Commit `feat(web): session dialog and entry points`.

---

## Task 12: Dev fixture — implements 12

**Covers:** 12.1, 12.2, 12.3, 12.4
**Difficulty:** Hard
**Blocked by:** Task 8

**Files:**
- Create: `apps/web/src/lib/features/dev-fixture/server/{fixture-agent.ts,timeline-seed.ts,timeline-seed-ports.ts,timeline-counter.ts}`, `apps/web/src/lib/features/dev-fixture/schemas/timeline-seed.ts`
- Modify: `apps/web/src/lib/features/dev-fixture/server/{handles.ts,fixture-sessions.ts,fixture-reset.ts}`, `apps/web/src/lib/features/dev-fixture/remote/fixture.remote.ts`, `tests/journeys/support/seed.ts`, the seed helpers in `tests/e2e/support`, `tests/repo/{journeys-check.ts,journeys.test.ts}`; create `tests/repo/fixtures/journeys/good-seed-timeline/`
- Test: `tests/web/dev-fixture/{timeline-seed,fixture-agent}.test.ts`

- [ ] **Step 1:** `createFixtureAgent()` wraps `ScriptedAgentSession` of `@livespec/contracts/fakes` with `disposeAll`; `UiAdapters.agentSessions` gets it only with `LIVESPEC_DEV_FIXTURE=1`.
- [ ] **Step 2:** `createFixtureSessions(pool: () => Promise<SessionPool>)`, lazy because the adapters exist before the app scope: for a project registered as a timeline project `open` calls the pool and remembers the session id; `replace`, `interrupt` and `close` go to the pool for a remembered id, and the id `replace` returns is remembered too. The cwd is `/fixture/<change>`. Every other project keeps the fake ids.
- [ ] **Step 3:** Seed test over an app built with fakes: each scenario returns its ids, and running it twice after a reset gives the same view. Scenarios (project `acme/timeline-<scenario>`):

| Scenario | Holds |
|---|---|
| `running` | `per-ip-cap` in `build`: Define gate approved, issue 12 and Shaping `Rate limits` as origin, 3 USD of usage, a running main session with a read, an acknowledged and a queued Input, a running scout and a running implementer, one change it depends on and one that depends on it, an answered, a withdrawn and an open request |
| `loop` | The history of "Loop shows as new rows", with a spec delta |
| `units` | Unit `client-ip` with implement red, retry green, review with a finding, fix, re-review, with session ids on its receipts; `api` running; `form` blocked by it |
| `paused` | A paused change |
| `idle` | A started change with an idle main session |
| `activity` | A main session with 120 activity rows, the last ones an edit of `src/net/client-ip.ts` and a command with output |
| `shaping` | Active `Rate limits` with source 12, a confirmed finding with evidence `src/limits/check.ts:12`, a running session, two thread messages and one other message |
| `shaping-rounds` | A changes request `split the cap` and a second brief |
| `shaping-approved` | Approved, created `login-hardening` |
| `shaping-failed` | Active, three failed sessions |
| `large` | 60 steps, 20 units, 40 reviews, 10 sessions |

- [ ] **Step 4:** Implement. Changes, Shapings, requests, usage and thread messages go through their services. Units, receipts and review rounds go through their repositories, then `units.changed` and `reviews.changed` are published. Sessions: agent `fixture-agent` (command `pi-acp`, no enabled model), rows inserted, `setLaunch`, `idle`, then one `pool.recover(origin)`; a running session gets one `instruction` through the pool. A `queued` Input next to it is an `answer` with a `gate` trigger: a milestone waits for the turn's end. A second `seedTimeline` without `resetFixture` throws. For a Shaping, `await shapingSessions.ensure(id)` first, so the automatic session exists before it is changed.
- [ ] **Step 5:** `clearTimelineData`: close every non-ended pool session, then delete `session_activity`, `session_effort_triggers`, `sessions`, `input_transitions`, `inputs`, `unit_receipt`, `unit_amendment`, `unit`, `unit_plan`, `review_finding`, `review_round`, `review_budget`, `review_version`, `request_message`, `request_round`, `request`, `scout_finding`, `scout_survey` and the `fixture-agent` row. Call it before the change rows go. Test: after `resetFixture` no session is listed, and a `seedBoard` right after behaves as before.
- [ ] **Step 6:** `driveSession` (`start-turn` enqueues an `instruction` through the pool, because the scripted agent runs a turn only for a delivered Input), `driveChange`, `driveShaping`, `timelineCalls`, the journey helper `seedTimeline`, `seedTimeline` in `SEED_ALLOWED` with its good fixture. Run `bun test tests/web/dev-fixture tests/repo`. Expect PASS. Commit `test(web): timeline fixtures`.

---

## Task 13: Technical checks — implements 13

**Covers:** 13.1, 13.2, 13.3, 13.4
**Difficulty:** Normal
**Blocked by:** Task 11, Task 12

**Files:**
- Create: `tests/e2e/{timelines-live,timelines-request-count,timelines-remote,timelines-render}.check.ts`
- Modify: `tests/e2e/{dialogs,reference-chips}.check.ts`, the seed helpers in `tests/e2e/support`

- [ ] **Step 1:** `timelines-live`: "New step appears live", "Session state follows live", "Dependency merged while the dialog is open", "Shaping progress appears live", "Activity arrives live", "No stream per dialog" (count open `watchItems` requests with one and with three dialogs).
- [ ] **Step 2:** `timelines-request-count` (also a Shaping with an outcome, a waiting request and thread chips: at most one reference batch): "Small and large timeline" with `measureRequests` and `timelineCalls` for `running`, then `resetFixture`, then `large`; expanding a row makes one more request plus at most two batches.
- [ ] **Step 3:** `timelines-remote`: "Action updates in the same request" (leave out `getItem` of `timeline-step`: an expanded, unfinished row reads its own detail again), the 307 of a known page link, a failed older page and its retry, "Malformed argument", "Unknown item", "Change closed meanwhile" (merge through the fixture, then click), a double click on `Pause` sends one command, "Item of another project" (status 404).
- [ ] **Step 4:** `timelines-render`: "Markup in agent output"; the activity list keeps the reader's place on `Load older`, follows at the end, and does not follow when scrolled up; keyboard focus stays in the dialog when `Load older`, `Interrupt` and `Stop` disappear; a failed live reload is retried; in `dialogs.check.ts` "Live kind reloads by itself" and "Row of a kind without a dialog"; "Disclosure of an unclickable chip" uses a `scenario` chip, because change chips open a dialog now.
- [ ] **Step 5:** Run `task e2e:technical:replay`. Expect PASS. Commit `test(e2e): timelines technical checks`.

---

## Task 14: Journeys, docs and the full gate — implements 14

**Covers:** 14.1, 14.2, 14.3, 14.4, 14.5, 14.6
**Difficulty:** Normal
**Blocked by:** Task 11, Task 12

**Files:**
- Create: `tests/journeys/{timeline-change,timeline-shaping,timeline-session,timeline-actions}.journey.ts`, new `.e2e/cache/*.json`
- Modify: `tests/journeys/{board-changes,board-shapings}.journey.ts`, `docs/design/workbench/{10-user-and-web-ui.md,20-agents.md,04-change-briefs.md}`; delete the cache entry of `Row opens the change page`

- [ ] **Step 1:** One journey per user scenario, titled `<Requirement> / <Scenario>` (table below), seeded in `beforeEach` or by `seedTimeline` before `app.open`. The user's step is an `agent.act`; a scenario that only opens a dialog uses `app.open` with the deep link, as `chat-read.journey.ts` does.
- [ ] **Step 2:** Replace the board journey with `Board rows open dialogs / Row opens the change dialog` and add the Shaping one.
- [ ] **Step 3:** Record with `task e2e:journeys:record -- --workers 1` (`E2E_MODEL_*` and `CHROME_HEADLESS_SHELL_PATH` in the shell; if the model variables are missing, stop and ask). Then `task e2e:journeys:replay` twice. Expect PASS with no model call.
- [ ] **Step 4:** Docs: the live activity uses the dialog stack's stream; an interrupted session waits for a new instruction or answer; a board click opens the dialog; the change dialog's related groups.
- [ ] **Step 5:** Write the scenario ↔ journey matrix for `apply.md`. Run `task check`, `task e2e:technical:replay`, `task e2e:journeys:replay`. Commit `test(journeys): timelines and sessions`.

---

## Scenario → test

Scenarios marked *existing* are unchanged text inside a MODIFIED block; their current test must stay green.

### composition-root

- Timelines resolve → `tests/web/composition/timelines.test.ts`
- Forge token is redacted → `tests/web/composition/sessions.test.ts`

### domain-contracts

- Turn end carries usage → *existing* `packages/contracts/tests/testing/agent-session.ts`
- Permission update → *existing* `packages/contracts/tests/ports/agent-session/fake.test.ts`
- Tool call update carries its diff → `packages/contracts/tests/ports/agent-session/fake.test.ts`
- Catalog is closed and complete → *existing, changed by Task 1* `packages/contracts/tests/events/catalog.test.ts`
- Payloads carry their subjects → *existing, changed by Task 1* `packages/contracts/tests/events/catalog.test.ts`
- Session activity event → *existing* `packages/contracts/tests/events/catalog.test.ts`
- Handlers switch exhaustively → *existing* `packages/contracts/tests/events/catalog.test.ts`
- Workflow outcome events → *existing* `packages/contracts/tests/events/catalog.test.ts`
- Input and routing events → *existing* `packages/contracts/tests/events/catalog.test.ts`
- Change lifecycle events → *existing* `packages/contracts/tests/events/catalog.test.ts`
- Request round events → *existing* `packages/contracts/tests/events/catalog.test.ts`
- Docs live signals → *existing* `packages/contracts/tests/events/catalog.test.ts`
- Shaping lifecycle events → *existing* `packages/contracts/tests/events/catalog.test.ts`
- Decider event with a tier move → *existing* `packages/contracts/tests/events/catalog.test.ts`
- Project removed event → *existing* `packages/contracts/tests/events/catalog.test.ts`
- Units changed event → *existing* `packages/contracts/tests/events/catalog.test.ts`
- Chat message event → *existing* `packages/contracts/tests/events/catalog.test.ts`
- Reviews changed event → *existing* `packages/contracts/tests/events/catalog.test.ts`
- Scouts changed event → *existing* `packages/contracts/tests/events/catalog.test.ts`
- Session state event → `packages/contracts/tests/events/catalog.test.ts`

### inputs

- Check stops the batch → `packages/inputs/tests/server/input-delivery.test.ts`
- Caller's write commits with the Input → `packages/inputs/tests/server/input-queue.test.ts`

### orchestrator

- Two pages → *existing* `packages/orchestrator/tests/server/list.test.ts`
- Routing in the list equals the routing log → *existing* `packages/orchestrator/tests/server/list.test.ts`
- Bad cursor and limit → *existing* `packages/orchestrator/tests/server/list.test.ts`
- Messages of one thread → `packages/orchestrator/tests/server/list.test.ts`

### requests

- Waiting list in one query → *existing* `packages/requests/tests/server/reads.test.ts`
- Requests of a change → *existing* `packages/requests/tests/server/reads.test.ts`
- One read for the dialog → *existing* `packages/requests/tests/server/reads.test.ts`
- Rows carry origin and answer → `packages/requests/tests/server/reads.test.ts`
- Own answer in a row → `packages/requests/tests/server/reads.test.ts`

### session-pool

- Edited file is stored with its diff → `packages/session-pool/tests/server/activity-detail.test.ts`
- Long output keeps its end → `packages/session-pool/tests/server/activity-detail.test.ts`
- Many diffs are bounded → `packages/session-pool/tests/server/activity-detail.test.ts`
- Older rows have no detail → `packages/session-pool/tests/store/migrations.test.ts`
- Secret in a command's output → `packages/session-pool/tests/server/activity-detail.test.ts`
- Secret known after the launch → `packages/session-pool/tests/server/activity-detail.test.ts`
- Secret in a message and a permission title → `packages/session-pool/tests/server/activity-detail.test.ts`
- Short values are left alone → `packages/session-pool/tests/server/activity-detail.test.ts`
- Queued signal does not restart the session → `packages/session-pool/tests/server/interrupt.test.ts`
- Milestone queued before the interrupt waits → `packages/session-pool/tests/server/interrupt.test.ts`
- Instruction during the ending turn → `packages/session-pool/tests/server/interrupt.test.ts`
- New instruction ends the wait → `packages/session-pool/tests/server/interrupt.test.ts`
- Wait survives a restart → `packages/session-pool/tests/server/interrupt.test.ts`
- Replacement does not wait → `packages/session-pool/tests/server/interrupt.test.ts`
- Interrupt of an idle session starts no wait → `packages/session-pool/tests/server/interrupt.test.ts`
- Earlier wait is kept → `packages/session-pool/tests/server/interrupt.test.ts`
- Turn ended just before the interrupt → `packages/session-pool/tests/server/interrupt.test.ts`
- Unanswered steering request → `packages/session-pool/tests/server/interrupt.test.ts`
- Second Input of a wake hangs → `packages/session-pool/tests/server/interrupt.test.ts`
- Hung subagent does not hold the interrupt → `packages/session-pool/tests/server/interrupt.test.ts`
- Agent finishes as the cancel arrives → `packages/session-pool/tests/acp/turns.test.ts`
- Late steering answer → `packages/session-pool/tests/acp/turns.test.ts`
- Late injected answer → `packages/session-pool/tests/acp/turns.test.ts`
- Queue-only instruction wakes an idle session → `packages/session-pool/tests/server/queued-events.test.ts`
- Queue-only instruction reaches a running session → `packages/session-pool/tests/server/queued-events.test.ts`
- Milestone still waits for its decision → `packages/session-pool/tests/server/queued-events.test.ts`
- Input of an unknown session → `packages/session-pool/tests/server/queued-events.test.ts`
- Ensure reports what it did → `packages/session-pool/tests/server/shaping-sessions.test.ts`
- One session is read → `packages/session-pool/tests/server/reads.test.ts`
- pi usage is read from its metadata → *existing* `packages/session-pool/tests/domain/usage-map.test.ts`
- Agent process dies → *existing* `packages/session-pool/tests/acp/turns.test.ts`
- Diff and output are mapped → `packages/session-pool/tests/acp/turns.test.ts`
- Failed call reports no diff → `packages/session-pool/tests/acp/turns.test.ts`
- Input reaches a running session at its next step → *existing* `packages/session-pool/tests/server/inputs.test.ts`
- Trigger is recorded with the Input → *existing* `packages/session-pool/tests/server/inputs.test.ts`
- Phase entry reaches the pool as a milestone → *existing* `tests/web/composition/milestones.test.ts`
- Repeated phase entry asks once → *existing* `tests/web/composition/milestones.test.ts`
- Input without a trigger keeps the queue path → *existing* `tests/web/composition/milestones.test.ts`
- Pool refusal is the port's failure → *existing* `tests/web/composition/milestones.test.ts`
- Gate answer reaches the pool as a milestone → *existing* `tests/web/composition/milestones.test.ts`
- Stuck answer reaches the pool as a milestone → *existing* `tests/web/composition/milestones.test.ts`
- Secret variable is not logged → *existing* `packages/session-pool/tests/server/assemble.test.ts`
- Created and failed sessions publish events → *existing* `packages/session-pool/tests/server/launch.test.ts`
- Agent exits → *existing* `packages/session-pool/tests/server/updates.test.ts`
- Turn start and end publish the state → `packages/session-pool/tests/server/updates.test.ts`
- Interrupt stops subagents → *existing* `packages/session-pool/tests/server/lifecycle.test.ts`
- Token is refused after close → *existing* `packages/session-pool/tests/server/lifecycle.test.ts`
- Held Input survives an interrupt → *existing* `packages/session-pool/tests/acp/turns.test.ts`
- Stopping a pending session → *existing* `packages/session-pool/tests/server/lifecycle.test.ts`
- Stopped session refuses Inputs → *existing* `packages/session-pool/tests/server/lifecycle.test.ts`
- Stop while the agent is starting → *existing* `packages/session-pool/tests/server/silent-start.test.ts`
- Dispose while the agent is starting → *existing* `packages/session-pool/tests/server/silent-start.test.ts`
- Pending session keeps its pack after a restart → *existing* `packages/session-pool/tests/server/recovery.test.ts`
- Restart delivers unread Inputs once → *existing* `packages/session-pool/tests/server/recovery.test.ts`
- Failed resume keeps Inputs → *existing* `packages/session-pool/tests/server/recovery.test.ts`
- Successor stored before the starting session fails → *existing* `packages/session-pool/tests/server/recovery.test.ts`
- Starting session fails without a successor → *existing* `packages/session-pool/tests/server/recovery.test.ts`
- List does not touch the agent → *existing* `packages/session-pool/tests/server/reads.test.ts`
- Activity pages by sequence → *existing* `packages/session-pool/tests/server/reads.test.ts`
- Activity events are coalesced → *existing* `packages/session-pool/tests/server/updates.test.ts`
- Newest rows first page → `packages/session-pool/tests/testing/repository-contract.ts`
- Detail is read by row → `packages/session-pool/tests/server/reads.test.ts`
- Milestone waits for the turn boundary → *existing* `packages/session-pool/tests/server/milestones.test.ts`
- Flagged model is never changed → *existing* `packages/session-pool/tests/server/milestones.test.ts`
- Chat message never asks → *existing* `packages/session-pool/tests/server/effort-batch.test.ts`
- Chat trigger is delivered at once and decided at the step boundary → *existing* `packages/session-pool/tests/server/effort-batch.test.ts`
- Triggers of one step make one request → *existing* `packages/session-pool/tests/server/effort-batch.test.ts`
- Triggers during a running decision wait for the next boundary → *existing* `packages/session-pool/tests/server/effort-batch.test.ts`
- Milestone absorbs pending triggers → *existing* `packages/session-pool/tests/server/milestones.test.ts`
- Idle session decides at the first boundary of its turn → *existing* `packages/session-pool/tests/server/effort-batch.test.ts`
- Failed batch keeps the effort → *existing* `packages/session-pool/tests/server/effort-batch.test.ts`
- Subagent triggers are settled as kept → *existing* `packages/session-pool/tests/server/effort-batch.test.ts`
- Repeated trigger id makes no request → *existing* `packages/session-pool/tests/server/effort-batch.test.ts`
- Undecided trigger after a restart → *existing* `packages/session-pool/tests/server/recovery.test.ts`
- Same effort sends nothing → *existing* `packages/session-pool/tests/server/effort-batch.test.ts`
- Cache loss is measured → *existing* `packages/session-pool/tests/server/milestones.test.ts`
- Steering agent takes the Input at its next step → *existing* `packages/session-pool/tests/acp/turns.test.ts`
- Steering stays on after an injected answer → *existing* `packages/session-pool/tests/acp/turns.test.ts`
- Idle answer starts a turn with the Input → *existing* `packages/session-pool/tests/acp/turns.test.ts`
- Idle answer during a running prompt holds the Input → *existing* `packages/session-pool/tests/acp/turns.test.ts`
- Agent-started turn is not prompted again → *existing* `packages/session-pool/tests/acp/turns.test.ts`
- Agent-started turn on an idle session is delivered once → *existing* `packages/session-pool/tests/acp/turns.test.ts`
- Unknown steering answer holds Inputs → *existing* `packages/session-pool/tests/acp/turns.test.ts`
- Steering error answer holds Inputs → *existing* `packages/session-pool/tests/acp/turns.test.ts`
- Agent without steering gets the Input at the turn boundary → *existing* `packages/session-pool/tests/acp/turns.test.ts`
- Recorded pi-acp exchange decodes → *existing* `packages/session-pool/tests/acp/fixtures.test.ts`
- Recorded exchange matches pi-acp → *existing* `crates/pi-acp/tests/steering.rs`

### shaping

- Progress during review → *existing, changed by Task 1* `packages/shapings/tests/server/commands.test.ts`

### ui-board

- Row opens the change dialog → `tests/journeys/board-changes.journey.ts` "Board rows open dialogs / Row opens the change dialog"
- Row opens the Shaping dialog → `tests/journeys/board-shapings.journey.ts` "Board rows open dialogs / Row opens the Shaping dialog"

### ui-shell-dialogs

- Related groups in fixed order → *existing* `tests/e2e/dialogs.check.ts`
- Related row content → *existing* `tests/e2e/dialogs.check.ts`
- Row of a kind without a dialog → `tests/e2e/dialogs.check.ts`
- Spec item without a living version → `tests/e2e/dialogs.check.ts`
- Living spec item as a source → `tests/web/timelines/related.test.ts`, `tests/web/timelines/timeline.service.test.ts`, `tests/e2e/dialogs.check.ts`
- Unknown kind → *existing* `tests/e2e/dialogs.check.ts`
- Missing item → *existing* `tests/e2e/dialogs.check.ts`
- Development fixture kind → *existing* `tests/e2e/binary.check.ts`
- Kind with its own related panel → *existing* `tests/e2e/reference-chips.check.ts`
- Live kind reloads by itself → `tests/e2e/dialogs.check.ts`
- Version read without loading → `tests/web/dialogs/item.service.test.ts`
- Banner on change → *existing* `tests/e2e/live.check.ts`
- Item removed while open → *existing* `tests/e2e/live.check.ts`
- Reload clears the banner → *existing* `tests/e2e/live.check.ts`

### ui-timelines

- Change dialog opens → `tests/journeys/timeline-change.journey.ts` "Change dialog / Change dialog opens"
- Cost of the change → `tests/journeys/timeline-change.journey.ts` "Change dialog / Cost of the change"
- Unknown change → `tests/journeys/timeline-change.journey.ts` "Change dialog / Unknown change"
- Related items are grouped → `tests/journeys/timeline-change.journey.ts` "Change related items / Related items are grouped"
- Loop shows as new rows → `tests/journeys/timeline-change.journey.ts` "Change timeline rows / Loop shows as new rows"
- Abandoned change → `tests/web/timelines/change-rows.test.ts`
- Gate answer on its phase → `tests/journeys/timeline-change.journey.ts` "Requests and change reviews on their phase / Gate answer on its phase"
- Own answer is shown → `tests/web/timelines/change-rows.test.ts`
- Unit line expands to its steps → `tests/journeys/timeline-change.journey.ts` "Unit steps / Unit line expands to its steps"
- Steps stay with their build iteration → `tests/web/timelines/unit-lines.test.ts`
- Two personas review a unit → `tests/web/timelines/unit-lines.test.ts`
- Step opens its session → `tests/journeys/timeline-change.journey.ts` "Unit step names / Step opens its session"
- Blocked unit is listed → `tests/web/timelines/unit-lines.test.ts`
- Remaining phases are muted → `tests/journeys/timeline-change.journey.ts` "Expected steps / Remaining phases are muted"
- No expected steps outside a running flow → `tests/web/timelines/change-rows.test.ts`
- Row without data → `tests/journeys/timeline-change.journey.ts` "Row details / Row without data"
- Expanded rows stay expanded → `tests/journeys/timeline-change.journey.ts` "Row details / Expanded rows stay expanded"
- Red unit step shows its output → `tests/journeys/timeline-change.journey.ts` "Row detail content / Red unit step shows its output"
- Merge conflict is the reason → `tests/web/timelines/row-detail.test.ts`
- Review row shows its findings → `tests/web/timelines/row-detail.test.ts`
- Notes of a changes request → `tests/web/timelines/row-detail.test.ts`
- Earlier define row → `tests/journeys/timeline-change.journey.ts` "Replaced documents / Earlier define row"
- Open question marks its row → `tests/journeys/timeline-change.journey.ts` "Waiting requests on rows / Open question marks its row"
- Cancelled review round → `tests/web/timelines/change-rows.test.ts`, `tests/web/timelines/unit-lines.test.ts`
- New step appears live → `tests/e2e/timelines-live.check.ts`
- Session state follows live → `tests/e2e/timelines-live.check.ts`
- Dependency merged while the dialog is open → `tests/e2e/timelines-live.check.ts`
- Shaping progress appears live → `tests/e2e/timelines-live.check.ts`
- No stream per dialog → `tests/e2e/timelines-live.check.ts`
- Shaping dialog opens → `tests/journeys/timeline-shaping.journey.ts` "Shaping dialog / Shaping dialog opens"
- Outcome links the changes → `tests/journeys/timeline-shaping.journey.ts` "Shaping dialog / Outcome links the changes"
- Request-changes round is a new row → `tests/journeys/timeline-shaping.journey.ts` "Shaping timeline / Request-changes round is a new row"
- Thread is read in the dialog → `tests/journeys/timeline-shaping.journey.ts` "Shaping thread / Thread is read in the dialog"
- Session opens from the change → `tests/journeys/timeline-session.journey.ts` "Session dialog / Session opens from the change"
- Labels of sessions (successors after a restart included) → `tests/web/timelines/session-label.test.ts`
- Diff of an edited file → `tests/journeys/timeline-session.journey.ts` "Session activity / Diff of an edited file"
- Activity arrives live → `tests/e2e/timelines-live.check.ts`
- Markup in agent output → `tests/e2e/timelines-render.check.ts`
- Older activity loads on request → `tests/journeys/timeline-session.journey.ts` "Activity pages / Older activity loads on request"
- Burst larger than a page → `tests/web/timelines/activity-pages.test.ts`
- Input states → `tests/journeys/timeline-session.journey.ts` "Session Inputs / Input states"
- Pause from the dialog → `tests/journeys/timeline-actions.journey.ts` "Pause and resume a change / Pause from the dialog"
- Resume from the dialog → `tests/journeys/timeline-actions.journey.ts` "Pause and resume a change / Resume from the dialog"
- Interrupt stops the turn → `tests/journeys/timeline-actions.journey.ts` "Interrupt a change / Interrupt stops the turn"
- Interrupt without a running turn → `tests/web/timelines/timeline-actions.test.ts`, `tests/e2e/timelines-remote.check.ts`
- Main session is replaced → `tests/journeys/timeline-actions.journey.ts` "New session of a change / Main session is replaced"
- Missing main session is opened → `tests/web/timelines/timeline-actions.test.ts`
- Shaping session after repeated failures → `tests/journeys/timeline-shaping.journey.ts` "New session of a Shaping / Shaping session after repeated failures"
- Shaping with a live session → `tests/web/timelines/timeline-actions.test.ts`, `tests/e2e/timelines-remote.check.ts`
- Stop closes the subagent → `tests/journeys/timeline-actions.journey.ts` "Stop a subagent / Stop closes the subagent"
- Main session cannot be stopped → `tests/web/timelines/timeline-actions.test.ts`, `tests/e2e/timelines-remote.check.ts`
- Change closed meanwhile → `tests/e2e/timelines-remote.check.ts`
- Old change link opens the dialog → `tests/journeys/timeline-actions.journey.ts` "Timeline page links / Old change link opens the dialog"
- Item of another project → `tests/e2e/timelines-remote.check.ts`
- Malformed argument → `tests/e2e/timelines-remote.check.ts`
- Action updates in the same request → `tests/e2e/timelines-remote.check.ts`
- Unknown item → `tests/e2e/timelines-remote.check.ts`
- Small and large timeline → `tests/e2e/timelines-request-count.check.ts`

### user-journeys

- Seed does not operate the UI → *existing* `tests/repo/journeys.test.ts`
- Usage is seeded through the fixture → *existing* `tests/repo/journeys.test.ts`
- Settings data is seeded through the fixture → *existing* `tests/repo/journeys.test.ts`
- Waiting requests are seeded through the fixture → *existing* `tests/repo/journeys.test.ts`
- Chat is seeded through the fixture → *existing* `tests/repo/journeys.test.ts`
- Clone progress is held by the fixture → *existing* `tests/journeys/connections-projects.journey.ts`
- Timelines are seeded through the fixture → `tests/repo/journeys.test.ts`, `tests/web/dev-fixture/timeline-seed.test.ts`, the `timeline-*` journeys
- Readiness check before hydration is refused → `tests/repo/test-determinism.test.ts`

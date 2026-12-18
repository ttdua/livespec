# Scout Results Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Scouts record findings and submit a result into a survey; the dispatching session gets exactly one result Input; a scout ending without a successor abandons its survey.

**Architecture:** New package `@livespec/scouts` (pure `domain/`, SQLite `store/`, `server/` service with outbox effects and an item source), reached by new scout tools in `@livespec/mcp` through ports. The composition root binds adapters over the session pool and the Input queue, subscribes to `session.ended` and reconciles open surveys at start. One pool fix stores a `starting` session's successor before failing it.

**Tech Stack:** TypeScript, Bun, Kysely on SQLite, valibot, `bun:test`.

## Global Constraints

- Bun only; exact dependency versions (`bun add -E`); `"license": "SEE LICENSE IN LICENSE.md"`.
- English code/comments/commits; TDD (failing test first); `bun run check` green at the end.
- `packages/scouts/src/domain/` imports only `@livespec/contracts` and relative paths; no clock, ids, random or I/O.
- No lint suppression in production code without an approved `lint/exceptions.json` entry.
- Logs never carry scout-written text (findings, summary, open points, task), only ids, counts and codes.
- One command = one `transact` unit; cross-module work through outbox effects with idempotency keys (30-platform §7).

## Review Focus

- A scout calls `submit_scout_result` twice concurrently → exactly one `submitted` transition and one delivery effect (Task 4: `submit` reads and writes inside the unit; test two parallel submits).
- Findings text with `</data>` or very long output → the Input stays one well-formed data block; the domain rejects >2000 text (Task 3, Task 4).
- A scout `session.ended` arrives while its successor is being stored on another path (replace) → reconcile still sees a live session (Task 2 order; Task 4 reconcile reads all task sessions).
- The parent Shaping is approved between submit and delivery → no Input to a closed session, effect done (Task 4 handler test).
- Restart between submit and close → scout closed once, one Input (Task 6 app test).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `scouts.changed` event | new | `{ surveyId: SessionId; version: number }` in `EventPayloads` and `EVENT_TYPES` (`packages/contracts/src/events/catalog.ts`) | yes |
| `renderDataBlock` export | modified (now exported) | `(b: DataBlock) => string` from `@livespec/prompts` | yes |
| `SurveySubject` | new | `{ kind: "shaping"; shapingId: ShapingId } \| { kind: "change"; changeId: ChangeId }` (`@livespec/scouts`) | yes |
| `ScoutFindingInput` | new | `{ text: string; files: readonly { path: string; line?: number }[]; evidence: readonly ({ kind: "file"; path: string; line: number } \| { kind: "command"; command: string; output: string } \| { kind: "link"; url: string })[] }` | yes |
| `ScoutResult` | new | `{ summary: string; openPoints: readonly string[] }` | yes |
| `SurveyState` | new | `{ kind: "open" } \| { kind: "submitted"; result: ScoutResult; closedAt: Date } \| { kind: "abandoned"; closedAt: Date }` | yes |
| `Survey` | new | `{ id: SessionId; taskId: string; projectId: ProjectId; subject: SurveySubject; dispatcher: SessionId; task: string; findings: readonly (ScoutFindingInput & { seq: number; recordedAt: Date })[]; state: SurveyState; version: number; openedAt: Date }` | yes |
| `FindingIssue` | new | `{ path: string; message: string }` | yes |
| `RecordOutcome` | new | `{ recorded: readonly number[]; rejected: readonly { index: number; issues: readonly FindingIssue[] }[] }` | yes |
| `ScoutsService` | new | `open(r: OpenSurvey): Async<Survey, "store-failed">`; `recordFindings(taskId: string, items: readonly unknown[]): Async<RecordOutcome, "survey-not-found" \| "survey-closed">`; `submit(taskId: string, raw: unknown): Async<Survey, "survey-not-found" \| "survey-closed" \| "invalid-result">`; `reconcile(taskId: string): Promise<void>`; `reconcileOpen(): Promise<void>`; `byTask(taskId): Promise<Survey \| undefined>`; `byId(id: SessionId): Promise<Survey \| undefined>`; `listBySubject(s: SurveySubject): Promise<readonly Survey[]>` | yes |
| `OpenSurvey` | new | `{ id: SessionId; taskId: string; projectId: ProjectId; subject: SurveySubject; dispatcher: SessionId; task: string }` | yes |
| `ScoutTaskSessions` (scouts port; named apart from the mcp `ScoutSessions`) | new | `ofTask(q: { taskId: string; subject: SurveySubject }): Promise<readonly { id: SessionId; state: PoolSessionStateName }[]>`; `close(id: SessionId): Promise<void>` where `PoolSessionStateName = "pending" \| "starting" \| "idle" \| "running" \| "closed" \| "failed" \| "exited"` | yes |
| `ParentSessions` (scouts port) | new | `latestOfRole(dispatcher: SessionId, subject: SurveySubject): Promise<{ id: SessionId; state: PoolSessionStateName } \| undefined>`; latest = highest `generation`, then latest `createdAt`, then `id`, among sessions of the dispatcher's role on the subject | yes |
| `ResultInputs` (scouts port) | new | `enqueue(i: { projectId: ProjectId; sessionId: SessionId; text: string; idempotencyKey: string }): Promise<void>` (class `signal`; throws on failure so the outbox retries) | yes |
| `ScoutsServiceDeps` | new | `{ db: Kysely<ScoutsDb>; sessions: ScoutTaskSessions; parents: ParentSessions; inputs: ResultInputs; clock; ids; bus; logger; tracer }` | yes |
| Effect kinds | new | `scouts.deliver-result` payload `{ surveyId: string }` key `scout-result:<surveyId>`; `scouts.close-scout` payload `{ surveyId: string }` key `scout-close:<surveyId>` | yes |
| `scoutsEffectHandlers(deps)` | new | `Readonly<Record<"scouts.deliver-result" \| "scouts.close-scout", EffectHandler>>` | yes |
| `scoutSurveyItemSource` | new | `ItemSource<ScoutsTables>`, `eventTypes: ["scouts.changed"]`, kind `session` | yes |
| `scoutsMigrations` | new | `ModuleMigrations`, module `scouts`; tables `scout_survey(id text pk, task_id text unique, project_id, subject_kind, subject_id, dispatcher, task, state, result text null (JSON), version integer, opened_at integer, closed_at integer null)`, `scout_finding(survey_id, seq, text, files (JSON), evidence (JSON), recorded_at, pk(survey_id, seq))` | no |
| `ScoutFindingArg` (mcp) | new | same shape as `ScoutFindingInput`, declared in `packages/mcp/src/scout-ports.ts` (mcp does not import scouts); issues reuse the existing `PortIssue` (`{ path: string; message: string }`) | yes |
| `ScoutSurveys` (mcp port) | new | `stateOf(taskId: string): Promise<"open" \| "submitted" \| "abandoned" \| undefined>`; `record(taskId: string, items: readonly ScoutFindingArg[]): Async<{ recorded: readonly number[]; rejected: readonly { index: number; issues: readonly PortIssue[] }[] }, string>`; `submit(taskId: string, r: { summary: string; openPoints: readonly string[] }): Async<{ surveyId: SessionId; findings: number }, string>` in `packages/mcp/src/scout-ports.ts`; `ScoutAgentPorts = { surveys: ScoutSurveys }` | yes |
| `createScoutTools(ports)` | new | `(ports: ScoutAgentPorts) => readonly AnyTool[]` from `@livespec/mcp` | yes |
| `createInMemoryScoutAgentPorts()` | new | in `@livespec/mcp/testing`; records calls, settable state per task | yes |
| `record_scout_findings` args | new | `{ findings: 1..50 × { text: string ≤2000, files: 1..20 × { path: string ≤500, line?: int ≥1 }, evidence: 1..20 × record_findings evidence variant } }` strict | yes |
| `submit_scout_result` args | new | `{ summary: string 1..4000, openPoints: 0..20 × one line 1..500 }` strict | yes |
| `AppDatabase` | modified | intersection in `apps/web/src/lib/server/composition/tokens.ts` adds `ScoutsTables` | no |
| `ScoutsToken` | new | `token<ScoutsService>("Scouts")` in `apps/web/src/lib/server/composition/tokens.ts` | no |

---

## Task 1: Contracts `scouts.changed` — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/events/catalog.ts`, `packages/contracts/src/events/catalog.test.ts`
- Modify (only if the typecheck flags them): `packages/orchestrator/src/server/event-routing.ts`, `packages/usage/src/store/facts-projector.ts`, other exhaustive switches

- [ ] **Step 1:** In `catalog.test.ts`, make these edits:
  - Change both hard-coded `48` counts to `49`.
  - Change the expected list and the `EVENT_TYPES.at(-1)` assertion to end with `scouts.changed`.
  - Add `scouts.changed` to the payload sample map and to the test's exhaustive switch.
  - Add test `"Scouts changed event"` that builds `{ type: "scouts.changed", payload: { surveyId: idOf("session","s-9"), version: 2 } }` as a `DomainEvent`.
- [ ] **Step 2:** Run `bun test packages/contracts/src/events/catalog.test.ts`. Expected: FAIL (48 types).
- [ ] **Step 3:** Add `"scouts.changed": { readonly surveyId: SessionId; readonly version: number }` to the payload map and `"scouts.changed": true` to the type set.
- [ ] **Step 4:** Run `bun run typecheck`; add a no-op `case "scouts.changed":` where an exhaustive switch fails. Then `bun test packages/contracts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(contracts): scouts.changed event`.

---

## Task 2: Pool stores the successor before failing a starting session — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/session-pool/src/server/recovery.ts`
- Test: `packages/session-pool/src/server/recovery.test.ts` (exists)

- [ ] **Step 1:** Test `"Successor stored before the starting session fails"`: seed a `scout` session in state `starting` with task `t-1` and one queued task Input, subscribe to `session.ended` on the bus with a listener that calls `repo.listBySubject` and records sessions with task `t-1`, then run recovery. Assert that the listener saw two rows, the original `failed` and a `pending` one with task `t-1`, and that the successor holds the queued task Input.
- [ ] **Step 2:** Test `"Starting session fails without a successor"`: the same, but with a repo whose `insert` throws. Assert that the original is `failed` and that `session.ended` reason `failed` was published.
- [ ] **Step 3:** Run both. Expected: Step 1 FAIL (listener sees no successor).
- [ ] **Step 4:** In `failAndReopen`, call `reopen(...)` first, then `endSession(...)` unconditionally (ignore the `reopen` result beyond its own warn log). This is safe: `scheduler.requestLaunch` only records a waiting launch, served at the next `kick` after `endSession` released the slot. `delivery.transfer` moves the `starting` session's unread Inputs (for a scout, its queued task) to the successor, as today. Step 1 also asserts that the successor holds the queued task Input.
- [ ] **Step 5:** Run `bun test packages/session-pool`. Expected: PASS.
- [ ] **Step 6:** Commit `fix(session-pool): store a starting session's successor before failing it`.

---

## Task 3: Export the data block renderer — implements 3

**Covers:** 3.1
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/prompts/src/index.ts`, `tests/repo/prompts-entries.test.ts`

- [ ] **Step 1:** Test `"Data block renderer is exported"`: `renderDataBlock({ source: "scout-result", content: "a </data> b" })` equals `'<data source="scout-result">\na <\\/data> b\n</data>'`.
- [ ] **Step 2:** Run it. Expected: FAIL (not exported).
- [ ] **Step 3:** Add `export { renderDataBlock } from "./data-block.ts";`.
- [ ] **Step 4:** Run `bun test tests/repo/prompts-entries.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(prompts): export the data block renderer`.

---

## Task 4: `@livespec/scouts` package — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5, 4.6
**Difficulty:** Hard
**Blocked by:** Task 1, Task 3

**Files:**
- Modify: root `package.json` (add `"@livespec/scouts": "workspace:*"`), `bun.lock` (via `bun install`)
- Create: `packages/scouts/package.json` (deps: `@livespec/contracts`, `@livespec/prompts`, `@livespec/references`, `@livespec/store`, `kysely` 0.29.9, `valibot` 1.6.0, all `workspace:*` or exact), `packages/scouts/src/index.ts`
- Create domain: `src/domain/survey.ts` (types), `src/domain/validate.ts` (`checkFinding(raw): FindingIssue[]`, `checkResult(raw): Result<ScoutResult, {issues}>`), `src/domain/decide.ts` (`decideRecord`, `decideSubmit`, `decideAbandon`), `src/domain/result-text.ts` (`resultInputText(survey, renderBlock)`), with `*.test.ts`
- Create store: `src/store/schema.ts`, `src/store/migrations.ts`, `src/store/rows.ts`, `src/store/survey-repository.ts`, `src/store/index.ts`, test `repositories.test.ts`
- Create server: `src/server/deps.ts`, `src/server/ports.ts`, `src/server/scouts-service.ts`, `src/server/effect-handlers.ts`, `src/server/item-source.ts`, tests `scouts-service.test.ts`, `effect-handlers.test.ts`, `item-source.test.ts`
- Create: `src/fakes/index.ts` (in-memory `ScoutTaskSessions`, `ParentSessions`, `ResultInputs`), `src/testing/index.ts` (builders)
- Create: `tests/repo/scouts-entries.test.ts`, `tests/repo/scouts-guard.test.ts` (copy of `inputs-guard.test.ts` for `packages/scouts/src/domain/`)

**Interfaces:**
- Consumes: `scouts.changed` (Task 1), `renderDataBlock` (Task 3).
- Produces: every `@livespec/scouts` contract row above.

- [ ] **Step 1:** Scaffold the package from `packages/sample`, then run `bun install`. Write the entries test (root exports `scoutsMigrations`, `createScoutsService`, `scoutsEffectHandlers`, `scoutSurveyItemSource`; `./fakes` and `./testing` importable) and the guard test. Run both: entries FAIL.
- [ ] **Step 2:** Domain tests (`validate.test.ts`):
  - `"Finding issues are named"`: blank text and `files[0].line = 0` give issues at `text` and `files.0.line`.
  - Text of 2001 characters gives an issue at `text`.
  - `checkResult` with summary `"   "` gives an issue at `summary`; a blank open point gives an issue at `openPoints.0`.
- [ ] **Step 3:** Domain tests (`decide.test.ts`):
  - `decideRecord` on `open` with one valid and one blank item → stores `[0]`, rejects 1 at `text`.
  - All rejected → no write.
  - On `submitted` → `survey-closed`.
  - `decideSubmit` on `open` → `submitted` with `closedAt = now`.
  - On `submitted`/`abandoned` → `survey-closed`.
  - `decideAbandon` on `submitted` → no change.
- [ ] **Step 4:** Result text tests (`result-text.test.ts`):
  - Submitted: the text starts with `Scout result ref:session/s-9@3 (submitted, 2 findings)`, then one `scout-result` block with the summary and the open points as `- ` lines.
  - Abandoned: header `(abandoned, 1 finding)`, then `The scout stopped without a result.`
  - A summary with `</data>` stays escaped.
- [ ] **Step 5:** Implement the domain until Steps 2–4 pass (`bun test packages/scouts/src/domain`).
- [ ] **Step 6:** Store tests (`repositories.test.ts`, on a test store migrated with `scoutsMigrations` plus the store's own):
  - "Migrations create the tables": both tables exist and are recorded under module `scouts`.
  - Insert then `byTask`.
  - A unique `task_id` returns the stored row.
  - Findings round-trip in seq order.
  - "Findings survive a restart" (close and reopen the store).
  - `listBySubject` in opening order.
  - `listOpen`.
- [ ] **Step 7:** Implement the store (repository methods `insertIfAbsent`, `byTask`, `byId`, `listBySubject`, `listOpen`, `appendFindings`, `saveState`), then run the store tests. Expected: PASS.
- [ ] **Step 8:** Service tests (`scouts-service.test.ts`, real SQLite and fakes for ports):
  - "Survey opened for a Shaping scout": version 1 and one `scouts.changed` after commit.
  - "Opening is idempotent by task".
  - "Mixed batch" (version +1).
  - "Findings after submission are refused".
  - "Submit closes the survey": effects `scout-result:s-9` and `scout-close:s-9` are in `store_effects`.
  - "Second submit is refused".
  - "Blank summary".
  - "Terminal states stay".
  - Reconcile cases: "Scout ended without a successor", "Successor keeps the survey open", "Unknown task changes nothing", "Submitted survey is not abandoned".
  - `reconcileOpen` continues past one failing survey (a `ScoutTaskSessions` fake whose `ofTask` throws for one task id).
  - Reconcile does nothing when the fake reports a live successor at the time of the read (documents that the read is outside the unit).
  - Two parallel `submit` calls give one transition.
- [ ] **Step 9:** Implement `createScoutsService(deps)`:
  - Each command is a `transact` unit that reads the survey through `uow.trx`, decides, writes, records `scouts.changed`, and enqueues effects on a terminal transition. Publish events after commit.
  - `reconcile` calls `deps.sessions.ofTask` outside the unit, then decides `abandon` inside it.
  - Logs carry ids and codes only.
- [ ] **Step 10:** Effect handler tests (`effect-handlers.test.ts`):
  - "Shaping session receives the result": the input fake holds one `signal` with key `scout-result:<id>`.
  - "Delivery runs twice": the fake is idempotent by key, and one Input remains.
  - "Replaced parent receives the result": the parent fake's latest is `s-3`.
  - "Failed parent keeps the result for its replacement": the latest is `failed`, and it is still enqueued to it.
  - "Abandoned survey is reported".
  - "Closed subject gets no Input": the handler resolves, enqueues nothing, and logs one line with the survey id.
  - "Scout closed after submit": `close` is called for each non-closed task session.
  - Close with no session is done.
- [ ] **Step 11:** Implement `scoutsEffectHandlers(deps)`. A malformed payload throws.
- [ ] **Step 12:** Item source test `"Parent reads the survey by reference"`: the upsert has kind `session`, id `s-9`, version = survey version, the text contains the findings and the summary, and state `submitted`. Implement `scoutSurveyItemSource`.
- [ ] **Step 13:** Run `bun test packages/scouts tests/repo` and `bun run lint`. Expected: PASS (repo invariant tests over manifests and licenses included).
- [ ] **Step 14:** Commit per layer as each passes: `feat(scouts): survey domain`, `feat(scouts): survey store`, `feat(scouts): survey service and result delivery`.

---

## Task 5: MCP scout tools — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/mcp/src/scout-ports.ts`, `packages/mcp/src/tools/scout.ts`, `packages/mcp/src/tools/scout.test.ts`, `packages/mcp/src/testing/scout-ports.ts`
- Create: `packages/mcp/src/tools/port-errors.ts` (moved `issueMessage`/`failed`)
- Modify: `packages/mcp/src/index.ts`, `packages/mcp/src/testing/index.ts`, `packages/mcp/src/testing/shaping-ports.ts`, `packages/mcp/src/shaping-ports.ts` (`ScoutStart` unchanged; its doc says the start also opens the survey), `packages/mcp/src/tools/shaping-agent.ts` (imports `port-errors.ts`), `packages/mcp/src/tools/shaping-agent.test.ts`, `tests/repo/mcp-guard.test.ts`, `tests/repo/mcp-entries.test.ts`

**Interfaces:**
- Produces: `ScoutSurveys`, `ScoutAgentPorts`, `createScoutTools`, `createInMemoryScoutAgentPorts`.

- [ ] **Step 1:** Tool tests (`scout.test.ts`, registry with shared read, Shaping and scout tools over fakes):
  - "Only scouts see the tools": the `scout` list has 6 tools; the `shaping` list has no scout tool.
  - "Another role cannot call them": `shaping` and `main` get `unavailable`, with no fake call.
  - "Tools refused after submission": `refused` "the survey is submitted".
  - "Scout without a survey".
  - Abandoned → "the survey is closed".
  - "Survey closed after the check": the fake's state is open, and `submit` answers `survey-closed` → `failed` `survey-closed`.
  - "Mixed batch through the tool".
  - "Malformed findings" (three cases).
  - "Result submitted" → `ok { surveyId, findings: 2 }`.
  - "Blank summary through the tool" → `failed` `invalid-result` with a message naming `summary`.
  - "No outcome can be given".
  - "Scout of a change".
- [ ] **Step 2:** Run it. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `scout-ports.ts`, the in-memory fake, and `tools/scout.ts`:
  - Role `["scout"]`.
  - Schemas per the contracts.
  - The check reads `stateOf(ctx.binding.taskId)`.
  - The issue message format matches `issueMessage` in `shaping-agent.ts`. Move `failed`/`issueMessage` to a shared `tools/port-errors.ts` and import it from both tool files.
- [ ] **Step 4:** Export from the root entry and from `testing/index.ts`. In the guard test, assert that the root entry imports nothing from `@livespec/scouts`. In the entries test, assert that `createScoutTools` is exported.
- [ ] **Step 5:** Extend the scout sessions fake in `testing/shaping-ports.ts` so the start records an opened survey `{ sessionId, dispatcher: caller, task }` in `calls.surveys` before the task. Add a settable `failSurvey(code)` that closes the scout, enqueues no task and answers `failed` with that code.
  - In `shaping-agent.test.ts`, extend "Scout started with its task" to assert the survey with the caller as dispatcher.
  - Add "Survey not opened": `failSurvey("store-failed")` → `failed` `store-failed`, one closed scout in the fake, no task.
- [ ] **Step 6:** Run `bun test packages/mcp tests/repo/mcp-*.test.ts`. Expected: PASS.
- [ ] **Step 7:** Commit `feat(mcp): scout tools record_scout_findings and submit_scout_result`.

---

## Task 6: App wiring — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2, Task 4, Task 5

**Files:**
- Create: `apps/web/src/lib/server/composition/wire-scouts.ts` (bind `ScoutsToken`, `session.ended` subscription, `startScouts(r)` → `reconcileOpen`), `apps/web/src/lib/server/composition/scouts-adapters.ts` (`scoutSessionsOf`, `parentSessionsOf`, `resultInputsOf`, `scoutAgentPortsOf`)
- Modify: `apps/web/package.json` (add `@livespec/scouts`), `compose.ts` (migrations, start steps), `tokens.ts` (`ScoutsToken`, `AppDatabase` adds `ScoutsTables`), `wire.ts` (item source, bind order), `wire-shapings.ts` (handlers, wake on `scouts.changed`), `wire-mcp.ts` (register scout tools), `shaping-agent-adapters.ts` (`scoutsOf.start` opens the survey), `tests/web/composition/wire.test.ts`, `tests/web/composition/compose.test.ts`
- Create: `tests/web/composition/scouts-adapters.test.ts`

**Interfaces:**
- Consumes: `ScoutsService`, `scoutsEffectHandlers`, `scoutSurveyItemSource`, `scoutsMigrations` (Task 4); `createScoutTools` (Task 5); the pool order (Task 2).
- Adapters:
  - `ScoutTaskSessions.ofTask`: `sqliteSessionRepository.listBySubject(poolSubjectOf(subject))` filtered by `taskId`.
  - `ScoutTaskSessions.close`: `pool.close`, where `session-not-found` counts as done.
  - `ParentSessions.latestOfRole`: find the dispatcher record for its role (none → `undefined`). Among `listBySubject(poolSubject)` rows with that role, pick the highest `generation`, then latest `createdAt`, then `id`.
  - Subjects map `{ kind: "shaping", shapingId }` ↔ pool `{ kind: "shaping", id }` and `{ kind: "change", changeId }` ↔ `{ kind: "change", id }` in one helper `poolSubjectOf`.
  - All adapters resolve the pool, the repository and the Input queue at call time, never at binding.
  - `ResultInputs.enqueue`: `InputQueueToken.enqueue({ class: "signal", ... })`; throws on `!ok`.

- [ ] **Step 1:** In `compose.test.ts` "Container from AppConfig", expect the `scouts` migration module. In `wire.test.ts`, add `describe("Scout results in the app")` reusing the `start()` helper shape of "Shaping agent tools in the app", with tests:
  - "Scout lists its tools in the app" (6 tools for `scout`).
  - "Shaping scout loop through the app": dispatch, then call the tools with a `scout` binding `{ sessionId: scoutId, role: "scout", subject: shaping, taskId: record.taskId }`. Run `EffectDispatcherToken.runDue()` and assert one `signal` for the Shaping session and the scout `closed`.
  - "Delivered once after a restart": dispose before `runDue`, then build a new container on the same world store and start its effects.
  - "Scout fails and is reported": the scripted ACP port exits the scout. Assert `abandoned` and one Input naming `abandoned`.
  - "Missed end is repaired at start": seed the survey and a `failed` scout row, then `startScouts`.
  - "Survey not opened": make `scouts.open` fail through an adapter override. Assert `failed` `store-failed`, the scout `closed`, and no task Input.
  - "Failed parent keeps the result for its replacement" (app level): fail the Shaping session after dispatch, submit, run effects, then let the Shaping sessions wiring replace it. Assert the replacement holds the result Input once.
  - Adapter test in `tests/web/composition/scouts-adapters.test.ts`: `latestOfRole` with generations 1 (`closed`), 2 (`failed`) and 3 (`pending`) returns generation 3; with only 1 and 2 it returns 2.
  - Existing "Scout enqueue failure closes the scout" stays green.
- [ ] **Step 2:** Run `bun test tests/web/composition`. Expected: the new tests FAIL.
- [ ] **Step 3:** Wiring:
  - Add `scoutsMigrations` after `reviewsMigrations`.
  - Bind `ScoutsToken` in `wire-scouts.ts` with the adapters. Subscribe to `session.ended` in the singleton factory: for a `scout` role, call `reconcile(taskId)` without awaiting it and log failures by code. Unsubscribe on dispose, as `wire-shaping-sessions.ts` does.
  - In `compose.ts`, add `bindScoutEvents(scope)` right before `startEffects`. It resolves `ScoutsToken`, which subscribes to `session.ended`, before any effect handler can build the pool through a lazy adapter and so before recovery. Add `await startScouts(scope)` (`reconcileOpen()`) right after `startEffects` and before `startSessions`.
  - Pool recovery is fire-and-forget once the MCP origin is set. A scout whose resume fails later publishes `session.ended`, which the subscription reconciles. Together the two cover the spec's "after the pool's recovery".
- [ ] **Step 4:** In `scoutsOf.start`:
  - Order: `pool.open`, then the survey, then the task enqueue (unchanged code after it). After `pool.open`, call `ScoutsToken.open({ id: opened.value, taskId, projectId, subject: { kind: "shaping", shapingId }, dispatcher: req.caller, task: req.task })`.
  - On failure, `pool.close(opened.value)`, log a warning with codes, and return the error.
  - Register `createScoutTools(scoutAgentPortsOf(r))` in `wire-mcp.ts`.
- [ ] **Step 5:** Add `...scoutsEffectHandlers(...)` to the dispatcher handlers, resolved lazily, as `reviewsEffectHandlers` is. Add `bus.subscribe("scouts.changed", () => void dispatcher.wake())`. Add `scoutSurveyItemSource` to the references projector sources in `wire.ts`.
- [ ] **Step 6:** Run `bun test tests/web/composition`. Expected: PASS.
- [ ] **Step 7:** Run `bun run check`. Expected: PASS (typecheck, lint, format, test, build).
- [ ] **Step 8:** Commit `feat(web): wire scout surveys, tools, delivery and reconcile`.

---

## Scenario → test

**scout-results**
- Migrations create the tables → `packages/scouts/src/store/repositories.test.ts` "Migrations create the tables"
- Domain stays pure → `tests/repo/scouts-guard.test.ts`
- Survey opened for a Shaping scout → `scouts-service.test.ts` "Survey opened for a Shaping scout"
- Opening is idempotent by task → `scouts-service.test.ts` "Opening is idempotent by task"
- Terminal states stay → `scouts-service.test.ts` "a submitted survey stays submitted when abandoned; an abandoned one refuses submit"
- Finding issues are named → `domain/validate.test.ts` "Finding issues are named"
- Mixed batch → `scouts-service.test.ts` "Mixed batch"
- Findings after submission are refused → `scouts-service.test.ts` "Findings after submission are refused"
- Findings survive a restart → `repositories.test.ts` "findings round-trip in seq order and survive a restart"
- Submit closes the survey → `scouts-service.test.ts` "Submit closes the survey"
- Second submit is refused → `scouts-service.test.ts` "Second submit is refused"
- Blank summary → `scouts-service.test.ts` "Blank summary"
- Scout ended without a successor → `scouts-service.test.ts` "Scout ended without a successor"
- Successor keeps the survey open → `scouts-service.test.ts` "Successor keeps the survey open"
- Unknown task changes nothing → `scouts-service.test.ts` "Unknown task changes nothing"
- Submitted survey is not abandoned → `scouts-service.test.ts` "Submitted survey is not abandoned"
- Shaping session receives the result → `effect-handlers.test.ts` "Shaping session receives the result"
- Delivery runs twice → `effect-handlers.test.ts` "Delivery runs twice"
- Replaced parent receives the result → `effect-handlers.test.ts` "Replaced parent receives the result"
- Failed parent keeps the result for its replacement → `effect-handlers.test.ts` "Failed parent keeps the result for its replacement"
- Abandoned survey is reported → `effect-handlers.test.ts` "Abandoned survey is reported"
- Closed subject gets no Input → `effect-handlers.test.ts` "Closed subject gets no Input"
- Scout text stays data → `domain/result-text.test.ts` "Scout text stays data"
- Scout closed after submit → `effect-handlers.test.ts` "Scout closed after submit"
- Scout resumed after submit is closed → `wire.test.ts` "Delivered once after a restart" (asserts the scout is `closed` too)
- Parent reads the survey by reference → `item-source.test.ts` "Parent reads the survey by reference"
- Surveys of a Shaping → `repositories.test.ts` "listBySubject keeps opening order and listOpen skips closed surveys"
- Only scouts see the tools → `packages/mcp/src/tools/scout.test.ts` "Only scouts see the tools"
- Scout of a change → `scout.test.ts` "Scout of a change"
- Another role cannot call them → `scout.test.ts` "Another role cannot call them"
- Tools refused after submission → `scout.test.ts` "Tools refused after submission"
- Scout without a survey → `scout.test.ts` "Scout without a survey"
- Survey closed after the check → `scout.test.ts` "Survey closed after the check"
- Mixed batch through the tool → `scout.test.ts` "Mixed batch through the tool"
- Malformed findings → `scout.test.ts` "Malformed findings"
- Result submitted → `scout.test.ts` "Result submitted"
- Blank summary through the tool → `scout.test.ts` "Blank summary through the tool"
- No outcome can be given → `scout.test.ts` "No outcome can be given"
- Scout lists its tools in the app → `tests/web/composition/wire.test.ts` "Scout lists its tools in the app"
- Shaping scout loop through the app → `wire.test.ts` "Shaping scout loop through the app"
- Delivered once after a restart → `wire.test.ts` "Delivered once after a restart"
- Scout fails and is reported → `wire.test.ts` "Scout fails and is reported"
- Missed end is repaired at start → `wire.test.ts` "Missed end is repaired at start"

**mcp-tools-shaping**
- Scout started with its task → `packages/mcp/src/tools/shaping-agent.test.ts` "Scout started with its task", and `wire.test.ts` "Shaping scout loop through the app" for the survey with the caller
- Caller session missing → `shaping-agent.test.ts` and `wire.test.ts` (existing)
- No role can be chosen → `shaping-agent.test.ts` (existing)
- Survey not opened → `shaping-agent.test.ts` "Survey not opened" and `wire.test.ts` "Survey not opened"

**session-pool**
- Pending session keeps its pack after a restart, Restart delivers unread Inputs once, Failed resume keeps Inputs → existing session-pool resume tests
- Successor stored before the starting session fails → `recovery.test.ts` "Successor stored before the starting session fails"
- Starting session fails without a successor → `recovery.test.ts` "Starting session fails without a successor"

**domain-contracts**
- Existing catalog scenarios → `packages/contracts/src/events/catalog.test.ts` (updated to 49)
- Scouts changed event → `catalog.test.ts` "Scouts changed event"

**role-prompts**
- Equal input gives equal output → existing prompts tests
- Data block renderer is exported → `tests/repo/prompts-entries.test.ts` "Data block renderer is exported"

**mcp-server**
- Entries resolve → `tests/repo/mcp-entries.test.ts` (extended with `createScoutTools`)

**composition-root**
- Container from AppConfig → `tests/web/composition/compose.test.ts` (adds `scouts`)
- Other existing scenarios → existing composition tests, unchanged

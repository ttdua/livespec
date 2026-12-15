# Shaping Session Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`shaping`, `session-pool`, `composition-root`) and `design.md`.

**Goal:** An active Shaping gets exactly one Shaping agent session in the session pool, with its work brief and a context Input built from source content and tags stored on the Shaping.

**Architecture:** `@livespec/shapings` stores optional `content` and `tags` per source version. `@livespec/session-pool/server` gains `createShapingSessions`: per-Shaping serialised `ensure` (open or replace, failure cap, context Input) and `close`, reading Shapings only through a `ShapingSessionSource` port. The web composition root implements the port from the Shapings and projects services, subscribes to Shaping and session events, and adds a start step.

**Tech Stack:** TypeScript, Bun (`bun test`), Kysely on SQLite, valibot-free hand validation in `shapings`, the existing DI container.

## Global Constraints

- Bun only; exact versions; no new dependency.
- English for code, comments and commits; TDD (failing test first).
- No lint suppressions in production code.
- Content bound 20 000 characters per source version; context cut 8 000 characters per source, the last character `…`; failure cap 3.
- Logs carry ids, codes and error names only, never content or brief text.

## Review Focus

1. A `session.ended` for a scout of a Shaping must not trigger `ensure` → test in Task 4 (`scout exit does not reopen`).
2. `ensure` running while recovery reopens a `starting` session at start must not open two sessions → Task 2 test `concurrent ensure and existing pending session open none`.
3. A Shaping approved while its `ensure` is in flight: the source answers nothing for a non-active Shaping, so no session is opened after close → Task 3 test `no request for a closed Shaping`; Task 4 test `approve closes`.
4. Old `shaping_source` rows (before the migration) must read back → Task 1 test `rows without content read back`.
5. A project whose lookup fails at start must not stop the start pass for other projects → Task 4 test `start pass continues past a failing Shaping`.
6. A `session.ended` handler awaiting `ensure` would deadlock on the session's serial chain → Task 4 test `session.ended publish does not wait for ensure`; Task 2 test `close after an in-flight ensure stops what it opened`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ShapingSource` (`@livespec/shapings`) | modified | each variant adds `content?: string` (1..20 000 chars) and `tags?: readonly CapabilityTag[]` (distinct) | yes |
| `shaping_source` table | modified | `content text null`, `tags text null` (JSON array of tags) via migration `202612280000_shapings_source_content` | no |
| `ListedSource` / `ShapingRow.sources` | modified | `ShapingSource extends infer S ? (S extends unknown ? Omit<S, "content"> : never) : never` (distributive: keeps `kind`) | yes |
| `ShapingSessionSource` (`@livespec/session-pool/server`) | new | `{ read(shapingId: ShapingId, generation: number): Promise<{ request: OpenSessionRequest; context: string } \| undefined> }` | yes |
| `ShapingSessions` | new | `{ ensure(shapingId: ShapingId, opts?: { retry?: boolean }): Promise<void>; close(shapingId: ShapingId): Promise<void> }` | yes |
| `createShapingSessions` | new | `(deps: { pool: Pick<SessionPool, "open" \| "replace" \| "close" \| "enqueue">; repo: Pick<SessionRepository, "listBySubject">; queue: Pick<InputQueue, "list">; source: ShapingSessionSource; logger: Logger }) => ShapingSessions`; `SessionRepository` type exported from `./server` beside `sqliteSessionRepository` | yes |
| `SHAPING_FAILURE_CAP` | new | `3` | no |
| `shapingContextKey` | new | `(shapingId, sessionId) => "shaping:<shapingId>:context:<sessionId>"` | no |
| `shapingSessionSource` (web composition) | new | `(deps: { shapings: Pick<ShapingsService, "get">; projects: Pick<ProjectService, "get">; logger: Logger }) => ShapingSessionSource` | no |
| `shapingContextText` (web composition) | new | `(s: ShapingDetail) => string` | no |
| `ShapingSessionsToken`, `startShapingSessions(r: Resolver): Promise<void>` | new | DI token and app start step | no |
| `bindShapingSessions(registry: Registry): Registry` | new | binds the token and the event subscriptions | no |
| `cutText` (`@livespec/decider`) | modified | exported: `(text: string, max: number) => string` (surrogate-safe, ends with `…`) | yes |

---

## Task 1: Shaping source content and tags — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/shapings/src/domain/shaping.ts`, `packages/shapings/src/domain/validate-open.ts`, `packages/shapings/src/store/migrations.ts`, `packages/shapings/src/store/schema.ts`, `packages/shapings/src/store/rows.ts`, `packages/shapings/src/store/shaping-repository.ts`, `packages/shapings/src/fakes/repository.ts`, `packages/shapings/src/server/reads.ts`, `packages/shapings/src/testing/repository-contract.ts`
- Test: `packages/shapings/src/domain/validate-all.test.ts`, `packages/shapings/src/server/commands.test.ts`, `packages/shapings/src/server/reads.test.ts`, `packages/shapings/src/store/*.test.ts` (contract run)

**Interfaces:**
- Produces: `ShapingSource` with optional `content`, `tags` (Contracts); `ShapingDetail.sources` carry both; `ShapingRow.sources` carry tags only.

- [ ] **Step 1: Failing validation tests** in `validate-all.test.ts`: `content and tags are accepted` (issue with content "Limit requests per IP", tags `["backend","security-review"]` → ok, same values); `invalid content and tags list every issue` (content of 20 001 chars, tags `["backend","cooking","backend"]` → issues at `sources.0.content`, `sources.0.tags.1`, `sources.0.tags.2`); `empty content is refused` (`""` → `sources.0.content`). Run `bun test packages/shapings/src/domain` → FAIL.
- [ ] **Step 2: Implement** in `validate-open.ts` `oneSource`: extend each kind's known fields with `content`, `tags`; helper `optionalContent(raw, path, issues)` (string, non-empty, ≤ `SOURCE_CONTENT_MAX = 20_000`) and `optionalTags(raw, path, issues)` (array; each a member of `CAPABILITY_TAGS` from `@livespec/contracts`, issue on unknown or repeated index); spread only defined fields. Add the fields to `ShapingSource` in `shaping.ts`. Run → PASS.
- [ ] **Step 3: Failing store tests** in `testing/repository-contract.ts`: `content and tags round-trip` (insert source with both, `sourcesOf` returns them); `rows without content read back` (row written with `content`/`tags` null → source without the keys). Run the contract for SQLite and the fake → FAIL.
- [ ] **Step 4: Implement** migration `202612280000_shapings_source_content` (`alter table shaping_source add column content text`; same for `tags text`), schema columns `content: string | null`, `tags: string | null`, `sourceToRow`/`rowToSource` (JSON encode tags; drop null), fake repository keeps fields. Run → PASS.
- [ ] **Step 5: Failing service tests** in `commands.test.ts` and `reads.test.ts` mirroring the spec scenarios: `source content and tags are kept`, `invalid content and tags are refused` (nothing stored), `same version with other content is skipped`, `a new version brings its own content`, `the list leaves content out`, `restart keeps content and tags`. Run → FAIL where behaviour is missing.
- [ ] **Step 6: Implement** `ListedSource` (Contracts) and in `reads.ts` `listShapings` map sources to drop `content`; add a type assertion in `reads.test.ts` that a listed issue source still narrows on `kind`. Confirm `addSources` uses `validateSources` (already shared) and the skip rule compares kind/ref/version only. Run `bun test packages/shapings` → PASS.
- [ ] **Step 7: Commit** `feat(shapings): store optional content and tags per source version`.

---

## Task 2: Shaping sessions in the pool — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `packages/session-pool/src/server/shaping-sessions.ts`, `packages/session-pool/src/server/shaping-sessions.test.ts`
- Modify: `packages/session-pool/src/server/index.ts` (also export type `SessionRepository`), `packages/session-pool/src/testing/support.ts` (add `SHAPING` id and `shapingRequest(over)` like `mainRequest`: subject shaping, role `shaping`, work `{ kind: "shaping" }`, generation 1, a `shaping` brief)

**Interfaces:**
- Consumes: `SessionPool.open/replace/close`, `SessionRepository.listBySubject`, `InputQueue.list` (scope by session, states `queued`/`delivered`), `pool.enqueue`.
- Produces: `createShapingSessions`, `ShapingSessions`, `ShapingSessionSource`, `shapingContextKey` (Contracts).

- [ ] **Step 1: Failing tests** in `shaping-sessions.test.ts` on `createBed({ tier: "deep" })` with a recording source (`reads: Array<{ id, generation }>`, answers `{ request: shapingRequest({ generation }), context: "ctx" }` or `undefined`):
  - `ensuring twice opens one session`: `Promise.all([ensure(S), ensure(S)])` → one row with role `shaping`, generation 1; one Input with key `shapingContextKey(S, id)`.
  - `a source without an answer opens nothing`: no rows, no Inputs.
  - `a failed session is replaced`: open gen 1, wait `idle` with its context delivered, `bed.port.finishTurn(id)` (context now read, `warmUntil` set), enqueue a `notice`, `bed.port.emit(id, { kind: "exited", code: 1 })` → `failed`; `ensure` → gen 2 exists, holds the notice and one fresh context (key with gen 2's id), gen 1 `failed`; gen 2 brief equals gen 1 brief.
  - `an unread context moves with the replacement`: `bed.port.create = async () => err(domainError("unavailable", "cannot start"))` so gen 1 fails at launch with its context still `queued`; restore `create`; `ensure` → gen 2 holds exactly one context Input (the moved one, key of gen 1).
  - `three failures in a row stop the replacements`: with `bed.port.create` failing as above, `ensure` three times waiting for each `failed`; `ensure` → no gen 4, `bed.logger.logs` has one `error` with `shapingId` and `count: 3`.
  - `a retry passes the cap once`: `ensure(S, { retry: true })` → gen 4 opened.
  - `a worked session resets the count`: gen 1 launches normally, finishes a turn and exits; then set `bed.port.create` to fail so gen 2 and 3 fail at launch; restore `create`; `ensure` → gen 4 opened (run is 2). Failing generations are controlled by swapping `create` before each `ensure`.
  - `concurrent ensure and existing pending session open none`: open gen 1 directly with the pool (pending, no origin); `ensure` → still one session; context enqueued once.
  - `closing stops the Shaping session and its scouts`: Shaping session idle, scout (`scoutRequest({ subject: shaping S })`) idle, a second scout closed → after `close(S)`, first two `closed`, third unchanged.
  - `a failed stop does not stop the others`: pass a `pool` whose `close` throws for the Shaping session → scout `closed`, one `warn` with that session id; a `close` answering `session-not-found` is logged the same way.
  - `close after an in-flight ensure stops what it opened`: source `read` gated on a promise; start `ensure`, call `close`, release the gate → the opened session ends `closed`.
  Run `bun test packages/session-pool/src/server/shaping-sessions.test.ts` → FAIL (module missing).
- [ ] **Step 2: Implement** `shaping-sessions.ts`:
  - `const LIVE = ["pending","starting","idle","running"]`; `SHAPING_FAILURE_CAP = 3`.
  - Per-Shaping chain: `Map<ShapingId, Promise<void>>`; `ensure` and `close` both append to it and remove it when last.
  - `ensure`: `rows = (await repo.listBySubject({ kind: "shaping", id })).filter(r => r.role === "shaping")`; `live = rows.find(LIVE)`; when none: `run` = count of rows from newest generation down while `state === "failed" && warmUntil === null`; at `run >= CAP && !retry` log `error("shaping session failure cap reached", { shapingId, count: run })` and return; `generation = max(generation) + 1 || 1`; `answer = await source.read(id, generation)`; `undefined` → return; `latest === undefined ? pool.open(answer.request) : pool.replace(latest.id, generation)`; on error log `warn` with code and return. For a live session, `answer = await source.read(id, live.generation)`.
  - Context: skip when `queue.list({ sessionId }, { states: ["queued","delivered"] })` has an Input whose key starts with `shaping:<id>:context:`; else `pool.enqueue(session, { projectId, class: "instruction", text: answer.context, idempotencyKey: shapingContextKey(id, session) })`.
  - `close`: rows of the subject in LIVE, each `pool.close` in try/catch; a thrown error or a `!ok` result → `warn("shaping session not closed", { shapingId, sessionId, error })` with the error name or code.
  - Export from `server/index.ts`. Run → PASS.
- [ ] **Step 3:** `bun test packages/session-pool` → PASS; `bun run typecheck` → no errors.
- [ ] **Step 4: Commit** `feat(session-pool): Shaping sessions with failure cap, context Input and close`.

---

## Task 3: Shaping session request, brief and context — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2 (added: imports the `ShapingSessionSource` type)

**Files:**
- Create: `apps/web/src/lib/server/composition/shaping-session-request.ts`, `tests/web/composition/shaping-session-request.test.ts`
- Modify: `packages/decider/src/rules/brief.ts`, `packages/decider/src/index.ts` (export `cutText`)

**Interfaces:**
- Consumes: `ShapingDetail` with source `content`/`tags` (Task 1); `ShapingSessionSource` type (Task 2); `cutText` (exported here).
- Produces: `shapingSessionSource(deps)`, `shapingContextText(s)` (Contracts).

- [ ] **Step 1: Failing tests** (fixtures as in `main-session-request.test.ts`, fake `shapings.get` and `projects.get`):
  - `request from an active Shaping`: sources issue #12 `Per-IP cap` tags `["backend"]`, message `m-7` tags `["backend","data"]` → request `{ projectId, subject: { kind: "shaping", id }, role: "shaping", cwd: project.clonePath, work: { kind: "shaping", sourceTags: ["backend","data"] }, generation: 2, taskId: "shaping:<id>" }`, no `pack`, no `priority`.
  - `shaping without tags`: work equals `{ kind: "shaping" }`.
  - `no request for a closed Shaping`: declined → `undefined`; queued → `undefined`; `projects.get` error → `undefined`.
  - `launch brief`: title `Rate limits`, #12 content "Limit requests per IP", related #9 `Old cap` closed reason `same endpoint` → `brief` equals `workBrief({ kind: "shaping", title: "Rate limits", sources: [{ title: "#12 Per-IP cap", body: "Limit requests per IP" }, { title: "message m-7", body: "" }], related: ["#9 Old cap (closed): same endpoint"] })`.
  - `context text`: contains `# Shaping: Rate limits`, `## Sources`, `#12 Per-IP cap (version v1)`, the content, `## Related issues`, `read_forge`; same output twice.
  - `long content is cut`: 9 000 chars → context holds the first 7 999 then `…`, not the 8 000th.
  Run `bun test tests/web/composition/shaping-session-request.test.ts` → FAIL.
- [ ] **Step 2: Implement** `shaping-session-request.ts`: `sourceLabel(s)` (`#<n> <title>` / `message <id>` / `<ref>`); `sourceTags(sources)` (ordered union); `relatedLine(r)`; cut with `cutText(content, 8000)` from `@livespec/decider` (export it from `rules/brief.ts` and the package index; no behaviour change); `shapingContextText`; `shapingSessionSource` reading `get`, requiring `state.stage === "active"`. Run → PASS.
- [ ] **Step 3: Commit** `feat(web): build the Shaping session request, brief and context`.

---

## Task 4: Wiring and start step — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3

**Files:**
- Create: `apps/web/src/lib/server/composition/wire-shaping-sessions.ts`, `tests/web/composition/shaping-sessions.test.ts`
- Modify: `apps/web/src/lib/server/composition/tokens.ts` (`ShapingSessionsToken`), `apps/web/src/lib/server/composition/wire.ts` (bind), `apps/web/src/lib/server/composition/compose.ts` (start step after `startSessions`), `tests/web/support/sessions.ts` (helpers `openShaping(app, projectId, input)`, `shapingSessionsOf(app, shapingId)`; call `startShapingSessions` in `wireSessions`)

**Interfaces:**
- Consumes: `createShapingSessions` (Task 2), `shapingSessionSource` (Task 3), `ShapingsToken`, `ProjectsToken`, `SessionPoolToken`, `InputQueueToken`, `EventBusToken`, `LoggerToken`, `StoreToken` (`sqliteSessionRepository`).
- Produces: `ShapingSessionsToken`, `startShapingSessions(r)`.

- [ ] **Step 1: Failing composed tests** in `shaping-sessions.test.ts` on `createWorld` + `wireSessions` + `ScriptedAcpSessions` + `seedProject`, origin set:
  - `activating a Shaping opens its session`: open active Shaping with #12 content and tag `backend` → `listSessions({ shapingId })` one `shaping` session; `port.created` request cwd is the project clone; first delivered Input is the context; the recorded decider request (`DeciderListToken` spy as in `sessions.test.ts`) holds `work.kind "shaping"`, source `#12 …` with the content, and needs include `backend`.
  - `queued Shaping gets its session on activation`: limit 1, decline the active one → the queued one gets one session.
  - `approving or declining closes the session`: two Shapings, decline one, approve the other (review stub as in shapings fixtures) → each Shaping session `closed`.
  - `a failed Shaping session is replaced`: scripted agent exits → second session generation 2.
  - `scout exit does not reopen`: a scout of the Shaping exits → still one `shaping` session.
  - `a restart opens no second session`: dispose, `wireSessions` again on the same world → still one.
  - `start opens the missing session`: Shaping stored active with no session (open with sessions wiring absent, then wire) → one after start.
  - `start pass continues past a failing Shaping`: one Shaping whose project lookup fails and one project whose `listShapings` throws (wrapped service), one fine → the fine one gets its session.
  - `session.ended publish does not wait for ensure`: source read gated; publishing `session.ended` resolves before the gate is released.
  - `a failing handler is logged`: source throws once → one `error` log with `shapingId` and error name; next activation still handled.
  - `disposed container ignores Shaping events`: dispose then publish `shaping.activated` on the bus → no session.
  Run `bun test tests/web/composition/shaping-sessions.test.ts` → FAIL.
- [ ] **Step 2: Implement** `wire-shaping-sessions.ts`: `bindShapingSessions(registry)` binding `ShapingSessionsToken` as a singleton built from the pool, `sqliteSessionRepository(store)`, the input queue, `shapingSessionSource({ shapings, projects, logger })`; subscriptions that start work without awaiting it (`void run().catch(log)`; D3: awaiting `ensure` from `session.ended` deadlocks on the session's serial chain) to `shaping.activated` → `ensure`, `shaping.approved`/`shaping.declined` → `close`, `session.ended` (reason `exited`/`failed`) → `repo.find(sessionId)`, when `subject.kind === "shaping" && role === "shaping"` → `ensure(subject.id)`; each handler `.catch` → `logger.error("shaping session handler failed", { shapingId, error: errorName(e) })`; unsubscribe on dispose (`WeakMap` pattern of `wire-shapings.ts`). `startShapingSessions(r)`: `projects.list()` in try/catch; per project `shapings.listShapings(p.id)` in its own try/catch, filtered `stage === "active"` → `ensure(id, { retry: true })`, each awaited in its own try/catch. Bind in `wire.ts`; call in `compose.ts` right after `startSessions(scope)`. Run → PASS.
- [ ] **Step 3:** `bun test tests/web/composition` → PASS (existing `sessions.test.ts` and `compose.test.ts` unchanged).
- [ ] **Step 4:** `bun run check` → all steps pass.
- [ ] **Step 5: Commit** `feat(web): open, replace and close Shaping sessions from Shaping and session events`.

---

## Scenario → test

**shaping**
- Open from issues → `commands.test.ts` › open from issues (existing)
- Open from a routed message → `commands.test.ts` › open from a routed message (existing)
- Source content and tags are kept → `commands.test.ts` › source content and tags are kept
- Invalid content and tags are refused → `validate-all.test.ts` › invalid content and tags list every issue; `commands.test.ts` › invalid content and tags are refused
- Invalid input lists every issue → `commands.test.ts` › invalid input stores nothing (existing)
- Repeated idempotency key → `commands.test.ts` › repeated idempotency key (existing)
- A new version of an issue is kept → existing `commands.test.ts` test
- Same source twice records once → existing `commands.test.ts` test
- Same version with other content is skipped → `commands.test.ts` › same version with other content is skipped
- A new version brings its own content → `commands.test.ts` › a new version brings its own content
- One call, every status → `reads.test.ts` (existing)
- The list leaves content out → `reads.test.ts` › the list leaves content out
- Restart keeps content and tags → `repository-contract.ts` › content and tags round-trip; `reads.test.ts` › restart keeps content and tags

**session-pool**
- A source without an answer opens nothing → `shaping-sessions.test.ts` › a source without an answer opens nothing
- Ensuring twice opens one session → › ensuring twice opens one session
- A failed session is replaced → › a failed session is replaced
- The context is enqueued once → › ensuring twice opens one session (one context Input)
- An unread context moves with the replacement → › an unread context moves with the replacement
- Three failures in a row stop the replacements → › three failures in a row stop the replacements
- A retry passes the cap once → › a retry passes the cap once
- Closing stops the Shaping session and its scouts → › closing stops the Shaping session and its scouts
- A failed stop does not stop the others → › a failed stop does not stop the others

**composition-root**
- Activating a Shaping opens its session → `tests/web/composition/shaping-sessions.test.ts` › activating a Shaping opens its session
- Queued Shaping gets its session on activation → › queued Shaping gets its session on activation
- Approving or declining closes the session → › approving or declining closes the session
- A failed Shaping session is replaced → › a failed Shaping session is replaced
- A failing handler is logged → › a failing handler is logged
- Disposed container ignores Shaping events → › disposed container ignores Shaping events
- Start opens the missing session → › start opens the missing session
- A restart opens no second session → › a restart opens no second session
- Request from an active Shaping → `shaping-session-request.test.ts` › request from an active Shaping
- No request for a closed Shaping → › no request for a closed Shaping
- Shaping without tags → › shaping without tags
- Launch decision carries the Shaping's brief → `tests/web/composition/shaping-session-request.test.ts` › launch brief; `tests/web/composition/shaping-sessions.test.ts` › activating a Shaping opens its session
- Long content is cut → `shaping-session-request.test.ts` › long content is cut

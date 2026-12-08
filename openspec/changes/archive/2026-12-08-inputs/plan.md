# Inputs Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`specs/inputs/spec.md`, `specs/composition-root/spec.md`) and `design.md`.

**Goal:** Ship `@livespec/inputs`, the per-session Input queue (classes, order, states, idempotency, delivery through `AgentSessionPort`, read/ack, replacement transfer) and routing records, wired into the composition root.

**Architecture:** Same layering as `@livespec/projects`: pure `src/domain/`, Kysely `src/store/` with migration module `inputs`, `src/server/` services wrapped in `traced`. `InputQueue` and `RoutingLog` need only the store and are bound in the composition root; `InputDelivery` adds `AgentSessionPort` and per-session serialization, and is exported for `session-pool` to bind (design D2).

**Tech Stack:** Bun 1.4, TypeScript (strict), Kysely 0.29.9 on `bun:sqlite` via `@livespec/store`, `bun:test`, fakes from `@livespec/contracts/fakes`.

## Global Constraints

- Bun only; exact versions; `"license": "SEE LICENSE IN LICENSE.md"`; English code, comments and commits.
- `src/domain/` imports only `@livespec/contracts` and relative paths; no `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.`, `process.`.
- Migration name: `202612080100_inputs_create_tables` (module `inputs`).
- Idempotency key: 1–200 characters, no control characters; unique across the store.
- Times are epoch milliseconds from `Clock`; ids from `IdGenerator.next("input")`.
- Every task ends with `bun run check` green for the touched packages (`bun test packages/inputs tests/repo` at minimum) and a commit.
- Coding standards: `coding-standards` + `ddd-standards`; one responsibility per file; no god service files (split per use case as `projects` does).

## Review Focus

1. **Concurrent `deliver` and `watch` updates on one session** → no Input recorded `read` before `delivered`. Pin: Task 4 test "turn-started during deliver records delivered then read" (the fake emits `turn-started` synchronously inside `port.deliver`; the read handler must queue behind the running delivery on the session chain, and the `read` update must accept `delivered`→`read` only).
2. **A key reused across sessions with different text** → first Input wins, no event. Pinned by the spec scenario (Task 3).
3. **Transfer requested while a delivery to the old session is mid-batch** → the transfer waits for the batch (shared session chain); every Input is handed to the old session once, then all of them (delivered, unread) move and are handed to the replacement once; nothing is lost or duplicated per session. Pin: Task 4 test "transfer waits for a running delivery". The defensive `markDelivered` → `false` path is pinned in Task 2 ("markDelivered returns false once the row moved").
4. **Watching the same session twice** → each read recorded once. Pin: Task 4 test "watch twice records one read transition".
5. **Unknown session on deliver (port `not-found`)** → error returned, Inputs stay `queued`. Pin: Task 4 test "unknown session returns not-found and keeps Inputs queued".

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `@livespec/inputs` package | new | entries `.` → `src/index.ts`, `./testing` → `src/testing.ts`; deps `@livespec/contracts`, `@livespec/store` (workspace), `kysely` `0.29.9` | yes |
| `INPUT_CLASSES` / `InputClass` | new | `readonly ["answer","instruction","signal","notice"]`; union | yes |
| `INPUT_STATES` / `InputState` | new | `readonly ["queued","delivered","read","acknowledged"]`; union | yes |
| `TransitionKind` | new | `InputState \| "transferred"` | yes |
| `Input` | new | `{ readonly id: InputId; readonly projectId: ProjectId; readonly sessionId: SessionId; readonly class: InputClass; readonly text: string; readonly idempotencyKey: string; readonly state: InputState; readonly position: number; readonly enqueuedAt: Date }` | yes |
| `InputTransition` | new | `{ readonly kind: TransitionKind; readonly sessionId: SessionId; readonly at: Date; readonly delivery?: DeliverResult }` (`delivery` only on `delivered`) | yes |
| `NewInput` | new | `{ projectId: ProjectId; sessionId: SessionId; class: InputClass; text: string; idempotencyKey: string }` | yes |
| `InputErrorCode` | new | `"invalid-input" \| "input-not-found" \| "not-an-instruction" \| "not-delivered" \| "same-session"` | yes |
| `validateNewInput` | new | `(raw: unknown) => Result<NewInput, DomainError<"invalid-input">>` | no (domain) |
| `wakes` | new | `(c: InputClass) => boolean` — `false` only for `notice` | no |
| `acknowledgeDecision` | new | `(input: Input \| undefined) => Result<"acknowledge" \| "already", DomainError<"input-not-found" \| "not-an-instruction" \| "not-delivered">>` (checks in that order) | no |
| `TRANSFERABLE_STATES` | new | `readonly InputState[]` = `["queued", "delivered"]`; single source for the transfer query (replaces `isTransferable`, removed as dead code) | no |
| `ROUTING_DECISIONS` / `RoutingDecision` | new | `readonly ["reply","command","attach","shape"]`; union | yes |
| `Routing` | new | `{ readonly decision: RoutingDecision; readonly changeId?: ChangeId; readonly inputId?: InputId }` (`changeId`/`inputId` only for `attach`) | yes |
| `RoutingRecord` | new | `{ readonly projectId: ProjectId; readonly messageId: string; readonly routing: Routing; readonly reason: string; readonly evidence: readonly string[]; readonly at: Date; readonly redirects: readonly (Routing & { readonly at: Date })[]; readonly current: Routing }` | yes |
| `RoutingErrorCode` | new | `"invalid-routing" \| "already-routed" \| "routing-not-found"` | yes |
| `validateRouting` | new | `(raw: unknown) => Result<Routing, DomainError<"invalid-routing">>` | no |
| `validateRecord` | new | `(raw: unknown) => Result<{ projectId; messageId; routing: Routing; reason: string; evidence: readonly string[] }, DomainError<"invalid-routing">>` | no |
| `currentRouting` | new | `(r: Pick<RoutingRecord,"routing"\|"redirects">) => Routing` | no |
| SQL `inputs` | new | `position integer primary key autoincrement, id text not null unique, project_id text not null, session_id text not null, class text not null, text text not null, idempotency_key text not null unique, state text not null, enqueued_at integer not null`; index `(session_id, state, position)` | no |
| SQL `input_transitions` | new | `input_id text not null references inputs(id), seq integer not null, kind text not null, session_id text not null, delivery text, at integer not null, primary key (input_id, seq)` | no |
| SQL `routing_records` | new | `project_id text not null, message_id text not null, decision text not null, change_id text, input_id text, reason text not null, evidence text not null /* JSON array */, at integer not null, primary key (project_id, message_id)` | no |
| SQL `routing_redirects` | new | `project_id, message_id, seq integer, decision text not null, change_id text, input_id text, at integer not null, primary key (project_id, message_id, seq)`, FK to `routing_records` | no |
| `InputsTables` | new | Kysely table interfaces for the four tables | yes |
| `inputsMigrations` | new | `ModuleMigrations` `{ module: "inputs", migrations: { "202612080100_inputs_create_tables": … } }` | yes |
| `NewInputRecord` | new | `Omit<Input, "position" \| "state">` (state is `queued` on insert) | no |
| `InputRepository` | new | `insertOrGet(i: NewInputRecord)` (the `queued` transition uses `i.enqueuedAt`) => Promise<{ input: Input; added: boolean }>`; `find(id) => Promise<Input \| undefined>`; `listBySession(s: SessionId, states: readonly InputState[]) => Promise<readonly Input[]>` (position order); `markDelivered(id, s: SessionId, r: DeliverResult, at: Date) => Promise<boolean>` (only if `queued` for `s`); `markRead(ids: readonly InputId[], s: SessionId, at: Date) => Promise<readonly InputId[]>` (only `delivered` for `s`); `acknowledge(id, at: Date) => Promise<void>`; `transfer(from, to, at: Date) => Promise<readonly InputId[]>`; `history(id) => Promise<readonly InputTransition[]>`; `hasQueuedWaking(s: SessionId) => Promise<boolean>` (queued non-`notice` Input of `s`, `limit 1`; added so `hasWakingInput` does not load every queued row) | yes (for fault-injecting tests) |
| `RoutingRepository` | new | `insert(r: Omit<RoutingRecord,"redirects"\|"current">) => Promise<boolean>` (`false` on existing key); `find(p: ProjectId, m: string) => Promise<RoutingRecord \| undefined>`; `appendRedirect(p, m, r: Routing, at: Date) => Promise<boolean>` (`false` when no record) | yes |
| `InputsRepositories` | new | `(db: Kysely<InputsTables>) => { inputs: InputRepository; routing: RoutingRepository }`; `sqliteInputsRepositories` implements it | yes |
| `InputsDeps` | new | `{ db: Kysely<OutboxTables & InputsTables>; repos: InputsRepositories; clock: Clock; ids: IdGenerator; bus: EventBus; logger: Logger; tracer: Tracer }` | yes |
| `InputQueue` | new | `enqueue(raw: unknown): Async<{ input: Input; added: boolean }, "invalid-input">`; `get(id: InputId): Async<Input, "input-not-found">`; `history(id: InputId): Async<readonly InputTransition[], "input-not-found">`; `hasWakingInput(s: SessionId): Promise<boolean>`; `acknowledge(id: InputId): Async<Input, "input-not-found" \| "not-an-instruction" \| "not-delivered">` | yes |
| `createInputQueue` | new | `(deps: InputsDeps) => InputQueue` | yes |
| `DeliveryError` | new | `DomainError<AgentSessionErrorCode \| "store-failed">` | yes |
| `DeliveryReport` | new | `{ readonly delivered: readonly { inputId: InputId; result: DeliverResult }[] }` | yes |
| `InputDelivery` | new | `deliver(s: SessionId, opts: { wake: boolean }): Promise<Result<DeliveryReport, DeliveryError>>`; `watch(s: SessionId): () => void`; `transfer(from: SessionId, to: SessionId): Async<readonly InputId[], "same-session">`; `settled(s: SessionId): Promise<void>` (resolves once all work queued on the session's chain, read updates included, has run) | yes |
| `createInputDelivery` | new | `(deps: InputsDeps & { port: AgentSessionPort }) => InputDelivery` | yes |
| `RoutingLog` | new | `record(raw: unknown): Async<RoutingRecord, "invalid-routing" \| "already-routed">`; `redirect(p: ProjectId, m: string, raw: unknown): Async<RoutingRecord, "invalid-routing" \| "routing-not-found">`; `get(p: ProjectId, m: string): Async<RoutingRecord, "routing-not-found">` | yes |
| `createRoutingLog` | new | `(deps: Pick<InputsDeps,"db"\|"repos"\|"clock"\|"logger"\|"tracer">) => RoutingLog` | yes |
| `@livespec/inputs/testing` | new | `setupInputs(opts?: { repos?: InputsRepositories; db?: Kysely<OutboxTables & InputsTables> })` (no `db` → a new `createTestStore`) → `{ store, db, deps, clock, ids, bus, logger, tracer, port: ScriptedAgentSession, queue, delivery, routing, openSession(id, state?) , dispose }`; `failingPort(port, failOnCall: number)` (returns `unavailable` on that call); `gatedPort(port) → { port, release(): void }` (holds the first `deliver` until `release`); `failOnceMarkDelivered(repos)`; `failingMarkRead(repos)`; `openSession(port, id, state?)`, `primerInputId(s)` (the Input that makes a session `running`), `portMethods(port)` (forwarding copy to override one method), `type InputsTestbed`. Internal update (Task 4): `deps` builds a second `createInputDelivery` over a wrapped port, the standalone helpers serve tests that own a fresh fake | yes |
| `AppDatabase` (web) | modified | `OutboxTables & ForgeTables & ProjectsTables & InputsTables` | no |
| `InputQueueToken`, `RoutingLogToken` (web) | new | `token<InputQueue>("InputQueue")`, `token<RoutingLog>("RoutingLog")` | no |

---

## Task 1: Package scaffold and domain rules — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/inputs/package.json`, `packages/inputs/src/index.ts`, `packages/inputs/src/testing.ts` (placeholder export until Task 3), `packages/inputs/src/domain/{values.ts,validate-input.ts,rules.ts,routing.ts}` with `*.test.ts` beside each
- Create: `tests/repo/inputs-entries.test.ts`, `tests/repo/inputs-guard.test.ts`
- Modify: root `package.json` (`devDependencies` `"@livespec/inputs": "workspace:*"`, as for `@livespec/projects`), `bun.lock` (via `bun install`)

**Interfaces:** Produces `INPUT_CLASSES`, `InputClass`, `INPUT_STATES`, `InputState`, `TransitionKind`, `Input`, `InputTransition`, `NewInput`, `InputErrorCode`, `validateNewInput`, `wakes`, `acknowledgeDecision`, `TRANSFERABLE_STATES`, `ROUTING_DECISIONS`, `RoutingDecision`, `Routing`, `RoutingRecord`, `RoutingErrorCode`, `validateRouting`, `validateRecord`, `currentRouting` (Contracts).

- [ ] **Step 1:** Copy `packages/sample` to `packages/inputs`, rename to `@livespec/inputs`, set entries `.`/`./testing`, add deps (`bun add -E kysely@0.29.9`, workspace deps as in `packages/projects/package.json`), `bun install`.
- [ ] **Step 2:** Write `tests/repo/inputs-guard.test.ts` by copying `tests/repo/projects-guard.test.ts` with `SRC = "packages/inputs/src/"`, dropping the `AgentSessionPort` rule (this package uses it in `server/`). Tests: invariant holds; a domain `kysely` import is reported; `Date.now()` in domain is reported. Write `tests/repo/inputs-entries.test.ts`: root entry exports `INPUT_CLASSES` equal to `["answer","instruction","signal","notice"]`; `./testing` entry is importable.
- [ ] **Step 3:** Write failing domain tests:
  - `validate-input.test.ts`: valid instruction passes; `class: "chat"` → `invalid-input`; key `""`, key `"k".repeat(201)`, key `"a\nb"`, text `"   "` → each `invalid-input`; key of exactly 200 chars passes; non-object input → `invalid-input`; `projectId`/`sessionId` parsed with `parseId`.
  - `rules.test.ts` (`acknowledgeDecision` also reports the refusal code): `wakes` false only for `notice`; `acknowledgeDecision(undefined)` → `input-not-found`; queued `answer` → `not-an-instruction` (order check); queued instruction → `not-delivered`; delivered/read instruction → `acknowledge`; acknowledged → `already`; `TRANSFERABLE_STATES` is exactly `queued`,`delivered`.
  - `routing.test.ts`: `attach` without change → `invalid-routing`; `reply` with a change → change dropped (stored routing has no `changeId`/`inputId`); `validateRecord` refuses empty reason, `[]` evidence, `[""]` quote, unknown decision `"forward"`; `currentRouting` returns original with no redirects, else the last redirect.
- [ ] **Step 4:** Run `bun test packages/inputs tests/repo/inputs-*` → FAIL (modules missing).
- [ ] **Step 5:** Implement the domain files per Contracts; use `isOneOf` and `parseId` from `@livespec/contracts`; key rule regex `/^[^\p{Cc}]{1,200}$/u`.
- [ ] **Step 6:** Run `bun test packages/inputs tests/repo` → PASS; `bun run typecheck && bun run lint && bun run format:check` → PASS.
- [ ] **Step 7:** Commit `feat(inputs): package scaffold and domain rules`.

---

## Task 2: Store tables and repositories — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/inputs/src/store/{schema.ts,migrations.ts,input-repository.ts,routing-repository.ts,rows.ts,index.ts}`, `packages/inputs/src/store/{migrations.test.ts,input-repository.test.ts,routing-repository.test.ts}`
- Modify: `packages/inputs/src/index.ts` (export `inputsMigrations`, `InputsTables`, `sqliteInputsRepositories`, repository types)

**Interfaces:** Consumes Task 1 domain types. Produces `InputsTables`, `inputsMigrations`, `InputRepository`, `RoutingRepository`, `InputsRepositories`, `sqliteInputsRepositories` (Contracts).

- [ ] **Step 1:** Failing `migrations.test.ts`: on `createTestStore({ modules: [inputsMigrations] })`, `sqlite_master` lists `inputs`, `input_transitions`, `routing_records`, `routing_redirects`; `kysely_migration` has `202612080100_inputs_create_tables`.
- [ ] **Step 2:** Failing `input-repository.test.ts` (real test store; this is the repository contract test of tasks 2.2, with one SQLite implementation and no in-memory variant, since services are tested on the real store): `insertOrGet` twice with the same key returns the first row and `added: false` the second time and no second transition; `listBySession` returns position order across classes; `markDelivered` returns `false` when the row is no longer `queued` for that session (test "markDelivered returns false once the row moved"); `markRead([])` is a no-op; `markRead` ignores ids not `delivered` for that session and returns those marked; `transfer` moves only `queued`/`delivered`, sets `queued`, appends `transferred` with the new session, keeps earlier transitions, returns ids in position order; `history` returns `seq` order with `delivery` only on `delivered`.
- [ ] **Step 3:** Failing `routing-repository.test.ts`: `insert` then `find` round-trips evidence array and `at`; second `insert` returns `false`; `appendRedirect` on missing record returns `false`; redirects come back in `seq` order with `current` computed via `currentRouting`.
- [ ] **Step 4:** Run `bun test packages/inputs/src/store` → FAIL.
- [ ] **Step 5:** Implement schema + migration (SQL per Contracts, one `sql\`…\`` per statement as in `packages/projects/src/store/migrations.ts`), row mappers in `rows.ts` (throw naming the id on an unknown stored class/state), repositories (`insertOrGet` = `insert … on conflict (idempotency_key) do nothing` then select by key; `seq` = `coalesce(max(seq),0)+1` per input; `transfer` in the caller's transaction).
- [ ] **Step 6:** Run `bun test packages/inputs` → PASS; typecheck/lint/format → PASS.
- [ ] **Step 7:** Commit `feat(inputs): tables, migration and repositories`.

---

## Task 3: InputQueue service — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create: `packages/inputs/src/server/{deps.ts,traced.ts,publish.ts,enqueue.ts,acknowledge.ts,input-queue.ts}`, `packages/inputs/src/server/input-queue.test.ts`
- Modify: `packages/inputs/src/testing.ts` (`setupInputs` without delivery yet), `packages/inputs/src/index.ts`

**Interfaces:** Consumes `InputsRepositories`. Produces `InputsDeps`, `InputQueue`, `createInputQueue`, `setupInputs` (Contracts). `traced.ts`/`publish.ts` copy the 20-line helpers from `packages/projects/src/server/` (no cross-package import of server internals).

- [ ] **Step 1:** Failing tests in `input-queue.test.ts`, one per spec scenario:
  - "New Input is queued": enqueue `instruction` key `chat:m-1` session `s-1` → `added: true`, state `queued`, history `[queued@s-1]`, bus has one `input.queued` `{ inputId, sessionId: "s-1" }`.
  - "Unknown class is refused" and "Invalid key or text is refused": each `invalid-input`, `listBySession` empty, bus empty.
  - "Repeated key returns the first Input": second call with other text and `s-2` → same id, first text, `s-1`, `added: false`, one event total.
  - "Waking input is reported": only `notice` → `false`; after `signal` → `true`.
  - "Instruction acknowledged after delivery" (mark delivered through the repository), "Answer cannot be acknowledged", "Queued instruction cannot be acknowledged", "Unknown input cannot be acknowledged"; enqueue for a never-opened session succeeds.
  - Spans: `enqueue` records `inputs.enqueue` with `input.id`; refusal sets `error.code` (use `recordingTracer` copied into `testing.ts`).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `createInputQueue(deps)`: `enqueue` validates, then `transact` with `insertOrGet` and, when added, `uow.recordEvent(input.queued)`; `publishAfterCommit` after commit. `acknowledge` runs find + `acknowledgeDecision` + write in one `transact` with repositories bound to `uow.trx` (never the outer `db` inside a unit: one connection → deadlock); `already` returns the Input without a write.
- [ ] **Step 4:** Run `bun test packages/inputs` → PASS; typecheck/lint/format → PASS.
- [ ] **Step 5:** Commit `feat(inputs): input queue service`.

---

## Task 4: InputDelivery against the agent session port — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Hard
**Blocked by:** Task 3

**Files:**
- Create: `packages/inputs/src/server/{session-chain.ts,deliver.ts,read-tracking.ts,transfer.ts,input-delivery.ts}`, tests `packages/inputs/src/server/{session-chain.test.ts,input-delivery.test.ts,read-tracking.test.ts,transfer.test.ts}`
- Modify: `packages/inputs/src/testing.ts` (add `delivery`, `port: ScriptedAgentSession`, `openSession`, `failingPort`, `gatedPort`, `failOnceMarkDelivered`, `failingMarkRead`), `packages/inputs/src/index.ts`

Read-tracking tests `await delivery.settled(s)` after `finishTurn`/`emit`/`interrupt` before asserting, because read updates run asynchronously on the session chain.

**Interfaces:** Consumes `InputQueue`, `InputRepository`, `AgentSessionPort` (`deliver`, `state`, `subscribe`), `ScriptedAgentSession` (`create`, `finishTurn`, `emit`, `interrupt`, `close`, `delivered`). Produces `InputDelivery`, `createInputDelivery`, `DeliveryError`, `DeliveryReport`.

- [ ] **Step 1:** Failing `session-chain.test.ts` for `createSessionChains()` → `{ run<T>(ids: readonly SessionId[], fn: () => Promise<T>): Promise<T> }`: two runs on one id execute one after another; runs on different ids overlap; a run on `[a, b]` waits for both; concurrent runs on `[a, b]` and `[b, a]` both complete (no deadlock); a throwing run does not block the next.
- [ ] **Step 2:** Failing `input-delivery.test.ts`, one test per scenario: "Running session is steered", "Notice does not wake an idle session", "Notice is delivered with the next turn", "Waking not allowed", "Closed session receives nothing", "Inputs are delivered in enqueue order", "Repeated delivery hands nothing new", "Concurrent deliveries do not duplicate" (`Promise.all` of two `deliver`), "Crash between send and record" (`failOnceMarkDelivered` → first call `store-failed`, retry → `port.delivered(s)` length 1, state `delivered`; the session is not watched here, because the `turn-started` of the failed call fires while the Input is still `queued`, so it would only become `read` at turn end), "Port failure stops the batch" (`failingPort(port, 2)`), "Transitions form the history" (with `watch`, `finishTurn`, `queue.acknowledge`), plus Review Focus 5 "unknown session returns not-found and keeps Inputs queued".
- [ ] **Step 3:** Failing `read-tracking.test.ts`: "Waking Input is read at turn start", "Steered Input is read when the turn completes", "Interrupted turn leaves Inputs unread" (then `deliver` again → `port.delivered` unchanged), `emit(turn-ended failed)` leaves `delivered`, "Read failure is logged, not thrown" (`failingMarkRead` + `recordingLogger` → one `warn` with `sessionId`), Review Focus 1 "turn-started during deliver records delivered then read" (history `queued, delivered, read`), Review Focus 4 "watch twice records one read transition", "Unwatched session records no read" (no `watch`; and `watch` then unsubscribe), "interrupted Input is read when a later turn completes".
- [ ] **Step 4:** Failing `transfer.test.ts`: "Unread Inputs reach the replacement session", "Transferred Inputs keep enqueue order", "Transfer onto the same session is refused", "Restart keeps the queue" (enqueue on a store from `createTestStore`, close it with `store.db.destroy()` (not `dispose`, which deletes the directory; the later `dispose` destroys again; if a second destroy throws, clean up with `rm` of `dirname(store.path)` instead), reopen with `openStore(store.path)` + `migrateToLatest`, new `setupInputs({ db })`, open `s-2` on a fresh `ScriptedAgentSession`, transfer, deliver → each unread once), Review Focus 3 "transfer waits for a running delivery" (`gatedPort` holding call 1; start `deliver(s-1)` with two queued Inputs, start `transfer(s-1, s-2)`, release the gate; assert `port.delivered(s-1)` lists both once, `transfer` returns both ids, then `deliver(s-2)` hands both once in order).
- [ ] **Step 5:** Run `bun test packages/inputs` → FAIL.
- [ ] **Step 6:** Implement `session-chain.ts` (per-id promise tail map; a multi-id run waits on the current tails of all ids and installs its own completion as the new tail of every id synchronously in one step, so no lock order exists to invert; entries removed when idle; duplicate ids in one run are deduped). Run `bun test packages/inputs/src/server/session-chain.test.ts` → PASS; commit `feat(inputs): per-session chains`.
- [ ] **Step 7:** Implement `deliver.ts` per design D4 (then run `input-delivery.test.ts` → PASS and commit `feat(inputs): deliver queued inputs`): inside `chains.run([s])`: `port.state(s)` (error → return it); `closed` → empty report; `idle` and (`!wake` or no waking Input among `listBySession(s, ["queued"])`) → empty report; else loop the queued list: `port.deliver(s, { inputId, text })` → on error return it; `markDelivered` in `transact` → throw → return `store-failed`; `false` → stop the loop (moved away). Span `inputs.deliver` with `session.id` and `inputs.count`.
- [ ] **Step 8:** Implement `read-tracking.ts`: `watch(s)` subscribes; each update is pushed onto `chains.run([s])`; `turn-started` → `markRead(inputIds, s)`; `turn-ended completed` → `markRead(listBySession(s, ["delivered"]).ids, s)`; each `markRead` runs in one `transact` on trx-bound repositories; errors → `logger.warn("input read recording failed", { sessionId, error })`; listener never throws or returns a rejected promise.
- [ ] **Step 9:** Implement `transfer.ts`: `same-session` refusal; `chains.run([from, to], …)` with `transact` → `repos.inputs.transfer(from, to, now)`; span `inputs.transfer`. Assemble `createInputDelivery` in `input-delivery.ts` with one shared `createSessionChains()`; `settled(s)` = `chains.run([s], async () => {})`.
- [ ] **Step 10:** Run `bun test packages/inputs` → PASS; typecheck/lint/format → PASS.
- [ ] **Step 11:** Commit `feat(inputs): delivery, read tracking and replacement transfer` (read tracking and transfer; Steps 6 and 7 committed their parts).

---

## Task 5: RoutingLog service — implements 5

**Covers:** 5.1
**Difficulty:** Easy
**Blocked by:** Task 3, Task 4 (the plan adds Task 3 because Task 5 reuses `deps.ts`, `traced.ts` and `testing.ts` created there, and Task 4 because both edit `testing.ts` and `src/index.ts`; Task 5 runs after Task 4)

**Files:**
- Create: `packages/inputs/src/server/routing-log.ts`, `packages/inputs/src/server/routing-log.test.ts`
- Modify: `packages/inputs/src/testing.ts` (add `routing` to `setupInputs`), `packages/inputs/src/index.ts`

**Interfaces:** Consumes `RoutingRepository`, `validateRecord`, `validateRouting`, `currentRouting`. Produces `RoutingLog`, `createRoutingLog`.

- [ ] **Step 1:** Failing tests: "Attach is recorded" (exact values from the spec, `at` = clock time), "Invalid routing is refused" (four calls, `get` → `routing-not-found` after), "Second record is refused", "Redirects are kept in order", "Redirect without a record is refused" (`m-9`), "Redirect to attach needs a change"; spans `routing.record`/`routing.redirect` with `error.code` on refusal.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `createRoutingLog(deps)`: validate, then `transact` with `insert`/`appendRedirect`; map `false` to `already-routed`/`routing-not-found`.
- [ ] **Step 4:** Run `bun test packages/inputs` → PASS; typecheck/lint/format → PASS.
- [ ] **Step 5:** Commit `feat(inputs): routing log`.


---

## Task 6: Composition root wiring — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Easy
**Blocked by:** Task 3, Task 5

**Files:**
- Modify: `apps/web/package.json` (`"@livespec/inputs": "workspace:*"`), `apps/web/src/lib/server/composition/tokens.ts`, `apps/web/src/lib/server/composition/wire.ts`, `apps/web/src/lib/server/composition/compose.ts`, `tests/web/composition/wire.test.ts`, `tests/web/composition/compose.test.ts`, `bun.lock`

**Interfaces:** Consumes `createInputQueue`, `createRoutingLog`, `sqliteInputsRepositories`, `inputsMigrations`, `InputsTables`. Produces `InputQueueToken`, `RoutingLogToken`, extended `AppDatabase`.

- [ ] **Step 1:** Failing tests:
  - `wire.test.ts` › "container from fakes": add `inputsMigrations` to `MODULES`; resolve `InputQueueToken` and `RoutingLogToken`.
  - new `wire.test.ts` › "Input queue from fakes": enqueue an `answer` through the resolved queue → `bus` (the `InMemoryEventBus`) has an `input.queued` event with that input id.
  - `compose.test.ts` › "container from AppConfig": `kysely_migration` includes `202612080100_inputs_create_tables`; `InputQueueToken` and `RoutingLogToken` resolve.
- [ ] **Step 2:** Run `bun test tests/web/composition` → FAIL.
- [ ] **Step 3:** Add `InputsTables` to `AppDatabase` and the two tokens in `tokens.ts`; bind both as `singleton` in `wire.ts` after `AppSettingsToken` with `{ db: StoreToken, repos: sqliteInputsRepositories, clock, ids, bus, logger, tracer }`; add `inputsMigrations` to `migrateToLatest` in `compose.ts`; `bun install`.
- [ ] **Step 4:** Run `bun run check` → all five steps PASS.
- [ ] **Step 5:** Commit `feat(composition-root): bind the input queue and routing log`.

---

## Scenario → test

**specs/inputs/spec.md**
- Migrations create the tables → `packages/inputs/src/store/migrations.test.ts` › "creates the inputs tables"
- Domain stays pure → `tests/repo/inputs-guard.test.ts` › "invariant holds on the repository"
- New Input is queued → `input-queue.test.ts` › "New Input is queued"
- Unknown class is refused → `input-queue.test.ts` › "Unknown class is refused"
- Invalid key or text is refused → `input-queue.test.ts` › "Invalid key or text is refused" (+ `validate-input.test.ts`)
- Repeated key returns the first Input → `input-queue.test.ts` › "Repeated key returns the first Input"
- Inputs are delivered in enqueue order → `input-delivery.test.ts` › "Inputs are delivered in enqueue order"
- Transferred Inputs keep enqueue order → `transfer.test.ts` › "Transferred Inputs keep enqueue order"
- Transitions form the history → `input-delivery.test.ts` › "Transitions form the history"
- Running session is steered → `input-delivery.test.ts` › "Running session is steered"
- Notice does not wake an idle session → `input-delivery.test.ts` › "Notice does not wake an idle session"
- Notice is delivered with the next turn → `input-delivery.test.ts` › "Notice is delivered with the next turn"
- Waking not allowed → `input-delivery.test.ts` › "Waking not allowed"
- Closed session receives nothing → `input-delivery.test.ts` › "Closed session receives nothing"
- Waking input is reported → `input-queue.test.ts` › "Waking input is reported"
- Repeated delivery hands nothing new → `input-delivery.test.ts` › "Repeated delivery hands nothing new"
- Concurrent deliveries do not duplicate → `input-delivery.test.ts` › "Concurrent deliveries do not duplicate"
- Crash between send and record → `input-delivery.test.ts` › "Crash between send and record"
- Port failure stops the batch → `input-delivery.test.ts` › "Port failure stops the batch"
- Waking Input is read at turn start → `read-tracking.test.ts` › "Waking Input is read at turn start"
- Steered Input is read when the turn completes → `read-tracking.test.ts` › "Steered Input is read when the turn completes"
- Interrupted turn leaves Inputs unread → `read-tracking.test.ts` › "Interrupted turn leaves Inputs unread"
- Unwatched session records no read → `read-tracking.test.ts` › "Unwatched session records no read"
- Read failure is logged, not thrown → `read-tracking.test.ts` › "Read failure is logged, not thrown"
- Instruction acknowledged after delivery → `input-queue.test.ts` › "Instruction acknowledged after delivery"
- Answer cannot be acknowledged → `input-queue.test.ts` › "Answer cannot be acknowledged"
- Queued instruction cannot be acknowledged → `input-queue.test.ts` › "Queued instruction cannot be acknowledged"
- Unknown input cannot be acknowledged → `input-queue.test.ts` › "Unknown input cannot be acknowledged"
- Unread Inputs reach the replacement session → `transfer.test.ts` › "Unread Inputs reach the replacement session"
- Restart keeps the queue → `transfer.test.ts` › "Restart keeps the queue"
- Transfer onto the same session is refused → `transfer.test.ts` › "Transfer onto the same session is refused"
- Attach is recorded → `routing-log.test.ts` › "Attach is recorded"
- Invalid routing is refused → `routing-log.test.ts` › "Invalid routing is refused"
- Second record is refused → `routing-log.test.ts` › "Second record is refused"
- Redirects are kept in order → `routing-log.test.ts` › "Redirects are kept in order"
- Redirect without a record is refused → `routing-log.test.ts` › "Redirect without a record is refused"
- Redirect to attach needs a change → `routing-log.test.ts` › "Redirect to attach needs a change"

**specs/composition-root/spec.md**
- Container from AppConfig → `tests/web/composition/compose.test.ts` › "container from AppConfig"
- App settings default from the home directory → `compose.test.ts` › "app settings default from the home directory" (unchanged)
- Settings reach the adapters → `compose.test.ts` › "settings reach the adapters" (unchanged)
- Store is closed last → `tests/web/composition/wire.test.ts` existing disposal test (unchanged)
- Container from fakes → `wire.test.ts` › "container from fakes"
- Input queue from fakes → `wire.test.ts` › "Input queue from fakes"
- Tea config path reaches the forge services → `compose.test.ts` › "Tea config path reaches the forge services" (unchanged)
- No DSN binds the no-op tracer → `compose.test.ts` › "No DSN binds the no-op tracer" (unchanged)
- DSN binds the Sentry adapters → `compose.test.ts` › "DSN binds the Sentry adapters" (unchanged)

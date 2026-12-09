# inputs-remote-ready Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`specs/inputs/spec.md`, `specs/domain-contracts/spec.md`) and `design.md`.

**Goal:** List reads with a fixed store-query count and after-commit domain events for every Input transition and routing write in `@livespec/inputs`.

**Architecture:** Repositories gain one by-project Input query and one two-query routing batch read. Services record events with `uow.recordEvent` inside the same `transact` as the change, then publish with `publishAfterCommit`. Services serialized on the session chain publish after the chain step (design D5). The catalog in `@livespec/contracts` gains two types.

**Tech Stack:** TypeScript, Bun (`bun test`), Kysely over SQLite (`@livespec/store`), `@livespec/contracts` fakes (`InMemoryEventBus`, `ManualClock`, `SequentialIdGenerator`, `ScriptedAgentSession`).

## Global Constraints

- Bun only; exact versions; no new dependency; no migration.
- Existing method signatures and results of `InputQueue`, `InputDelivery` and `RoutingLog` stay unchanged (only additions).
- Events are recorded in the unit of work and published only after commit with `publishAfterCommit(deps.bus, events, deps.logger)`; event ids come from `deps.ids.next("event")`, `occurredAt` from `deps.clock.now()`.
- Spans go through `traced(deps.tracer, name, attrs, fn)` from `@livespec/contracts/app` for operations returning a `Result`; reads that return plain values (the `list` methods) use `deps.tracer.span(name, fn, attrs)` directly.
- TDD: each step writes the failing test first. Follow `coding-standards` and `ddd-standards`.
- Gate: `bun run check` passes at the end of every task.

## Review Focus

- `list` with `states` omitted must include `acknowledged` and `read` Inputs (every state), not only the open ones.
- `RoutingLog.list` with duplicate ids returns one entry per requested position (no dedupe); with ids of another project returns `undefined`.
- A bus handler that throws must not change a service's result (already guaranteed by `publishAfterCommit`; one test for delivery).
- `InputDelivery.settled(s)` must also wait for pending read-event publishes, or tests and callers observe events late.
- A turn that starts with input ids also publishes `read` events (turn-start path), not only turn completion.

Tasks 3 and 4 both modify `domain/values.ts`, so they run one after the other: Task 3, then Task 4. Task 5 follows Task 4 (shared `input-events.test.ts`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EventPayloads["input.state-changed"]` | new | `{ readonly inputId: InputId; readonly sessionId: SessionId; readonly state: InputStateChange }` | yes |
| `InputStateChange` (contracts) | new | `"delivered" \| "read" \| "acknowledged" \| "transferred"` | yes |
| `EventPayloads["message.routed"]` | new | `{ readonly messageId: string; readonly decision: RoutedDecision; readonly changeId?: ChangeId }` | yes |
| `RoutedDecision` (contracts) | new | `"reply" \| "command" \| "attach" \| "shape"` | yes |
| `EVENT_TYPES` | modified | 28 entries; `"input.state-changed"`, `"message.routed"` appended after `"specs.exported"` | yes |
| `InputListScope` | new | `{ readonly sessionId: SessionId } \| { readonly projectId: ProjectId }` | yes |
| `InputQueue.list` | new | `list(scope: InputListScope, opts?: { readonly states?: readonly InputState[] }): Promise<readonly Input[]>` | yes |
| `RoutingLog.list` | new | `list(p: ProjectId, messageIds: readonly string[]): Promise<readonly (RoutingRecord \| undefined)[]>` | yes |
| `InputRepository.listByProject` | new | `listByProject(p: ProjectId, states: readonly InputState[]): Promise<readonly Input[]>` | no |
| `RoutingRepository.findMany` | new | `findMany(p: ProjectId, messageIds: readonly string[]): Promise<ReadonlyMap<string, RoutingRecord>>` | no |
| `InputRepository.markRead` | modified | `markRead(ids, s, at): Promise<readonly InputRef[]>` | no |
| `InputRepository.transfer` | modified | `transfer(from, to, at): Promise<readonly InputRef[]>` | no |
| `InputRef` | new | `{ readonly id: InputId; readonly projectId: ProjectId }` in `domain/values.ts` | no |
| `RoutingDeps` | modified | `Pick<InputsDeps, "db" \| "repos" \| "clock" \| "ids" \| "bus" \| "logger" \| "tracer">` | no |
| `PendingPublishes` | new | `{ track(s: SessionId, p: Promise<void>): void; settled(s: SessionId): Promise<void> }` in `server/input-delivery.ts` | no |
| `watchReads` | modified | `watchReads(deps: InputDeliveryDeps, chains: SessionChains, pending: PendingPublishes, s: SessionId): () => void` | no |
| `InputQueue` type | modified | adds member `list` (above) | yes |
| `RoutingLog` type | modified | adds member `list` (above) | yes |
| `inputStateChanged` | new | `inputStateChanged(deps: Pick<InputsDeps, "ids" \| "clock">, ref: InputRef, sessionId: SessionId, state: InputStateChange): EventOf<"input.state-changed">` in `server/input-events.ts` | no |
| `setupInputs` result `queries` | new | `{ readonly count: number; reset(): void }`, counting every Kysely query through the testbed's db | no (test helper) |
| `failOnceMarkDelivered` | modified | `failOnceMarkDelivered(repos, failOnCall = 1)` | no (test helper) |

---

## Task 1: Catalog events — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/events/catalog.ts`
- Test: `packages/contracts/src/events/catalog.test.ts`

**Interfaces:** Produces `InputStateChange`, `RoutedDecision`, the two `EventPayloads` entries (see Contracts), exported from the `@livespec/contracts` root.

- [ ] **Step 1:** In `catalog.test.ts`, add samples `"input.state-changed": { inputId: idOf("input","input-1"), sessionId: idOf("session","session-2"), state: "transferred" }` and `"message.routed": { messageId: "m-1", decision: "attach", changeId }`; extend the `EVENT_TYPES` expectation with the two types at the end and the size to `28`; rename the test to "lists the 28 types…". Add test "Input and routing events": builds a `message.routed` with `decision: "reply"` and no `changeId`, asserts `"changeId" in payload` is false for it and true for the attach sample, and that the transfer sample's `state` is `"transferred"` (samples typed as `DomainEvent`).
- [ ] **Step 2:** Run `bun test packages/contracts/src/events/catalog.test.ts` → FAIL (type and count).
- [ ] **Step 3:** In `catalog.ts`, export `InputStateChange` and `RoutedDecision`, add both payloads to `EventPayloads` and `EVENT_TYPE_KEYS` after `"specs.exported"`.
- [ ] **Step 4:** Run the test → PASS; run `bun run typecheck` (the exhaustive-switch test keeps its `@ts-expect-error`).
- [ ] **Step 5:** Commit `feat(contracts): add input.state-changed and message.routed events`.

---

## Task 2: List reads — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/inputs/src/testing.ts`, `packages/inputs/src/store/input-repository.ts`, `packages/inputs/src/store/routing-repository.ts`, `packages/inputs/src/store/index.ts`, `packages/inputs/src/server/input-queue.ts`, `packages/inputs/src/server/routing-log.ts`
- Test: `packages/inputs/src/store/input-repository.test.ts`, `packages/inputs/src/store/routing-repository.test.ts`, `packages/inputs/src/server/input-list.test.ts` (new), `packages/inputs/src/server/routing-list.test.ts` (new)

**Interfaces:** Produces `InputListScope`, `InputQueue.list`, `RoutingLog.list`, `listByProject`, `findMany`, testbed `queries`.

- [ ] **Step 1:** In `testing.ts`, wrap the testbed db with a `KyselyPlugin` counter (`transformQuery` increments, `transformResult` passes through), as in `packages/mcp-library/src/server/queries.test.ts`; build services on the wrapped db and expose `queries: { count, reset() }`. Run `bun test packages/inputs` → existing tests still pass.
- [ ] **Step 2:** Repository test `listByProject returns the project's Inputs in position order`: Inputs for `p-1/s-1`, `p-2/s-1`, `p-1/s-2` interleaved; `listByProject(p-1, INPUT_STATES)` returns the two `p-1` ids in enqueue order; `[]` states returns `[]`. Run → FAIL.
- [ ] **Step 3:** Implement `listByProject` (one `select … where project_id = ? and state in (…) order by position`; `[]` → `[]` without a query). Run → PASS.
- [ ] **Step 4:** In `input-list.test.ts`, write the scenarios "Session list in one query" (20 Inputs on `s-1`, 5 marked delivered via the repository; `queries.reset()`; `list({ sessionId })` equals the 20 in enqueue order with states; `queries.count === 1`; last span name `inputs.list` with `inputs.count: 20`), "State filter", "Project list", "Empty state filter" (`queries.count === 0`), plus Review Focus "omitted states include read and acknowledged". Run → FAIL.
- [ ] **Step 5:** Add `list` to the `InputQueue` type and implement it in `createInputQueue` (`input-queue.ts`): `states = opts?.states ?? INPUT_STATES`; dispatch on `"sessionId" in scope` to `listBySession` / `listByProject`; traced `inputs.list` with `session.id` or `project.id`, setting `inputs.count` on the span passed to the callback. Export `InputListScope`. Run → PASS.
- [ ] **Step 6:** Repository test `findMany returns records with redirects, keyed by message id` (3 records, one with two redirects, one id absent, one id of another project) and `findMany with no ids returns an empty map`. Run → FAIL.
- [ ] **Step 7:** In `routing-repository.ts`, extract `toRecord(p, row, redirectRows)` used by `find`; implement `findMany` with one query on `routing_records` (`project_id = p and message_id in ids`) and, only if any matched, one on `routing_redirects` ordered by `message_id, seq`, grouped per message. Run → PASS (old `find` tests included).
- [ ] **Step 8:** In `routing-list.test.ts`, write "Twenty messages in two queries" (20 recorded, 5 redirected twice; `queries.reset()`; `list(p-1, ids)` deep-equals `ids.map(get)`; `queries.count <= 2`; span `routing.list` with `messages.count: 20`), "Missing records", "Records of another project are not returned", plus Review Focus duplicates (`["m-1","m-1"]` → two equal entries) and empty ids (`[]`, zero queries). Run → FAIL.
- [ ] **Step 9:** Add `list` to the `RoutingLog` type and implement it in `createRoutingLog` (`routing-log.ts`): `[]` → `[]`; else `findMany` then `ids.map((m) => found.get(m))`; traced `routing.list` with `project.id`, `messages.count`. Run → PASS.
- [ ] **Step 10:** `bun run check`; commit `feat(inputs): list Inputs by scope and routing records by message ids`.

---

## Task 3: Routing events — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Easy
**Blocked by:** Task 1, Task 2

**Files:**
- Modify: `packages/inputs/src/server/routing-log.ts`, `packages/inputs/src/domain/values.ts`
- Test: `packages/inputs/src/server/routing-log.test.ts`

**Interfaces:** Consumes `EventPayloads["message.routed"]`, `RoutedDecision`. Produces `RoutingDeps` with `ids` and `bus`.

- [ ] **Step 1:** Tests "Record and redirect publish" (`bus.published` filtered to `message.routed`: `[{ projectId: P1, payload: { messageId: "m-1", decision: "reply" } }, { payload: { messageId: "m-1", decision: "attach", changeId: C2 } }]`, first payload has no `changeId` key) and "Refused routing publishes nothing" (second record of `m-1` and redirect of `m-9` → exactly one `message.routed`). Run → FAIL.
- [ ] **Step 2:** Add `"ids" | "bus"` to `RoutingDeps`; in `record` and `redirect`, `uow.recordEvent(messageRouted(...))` after a successful `insert` / `appendRedirect`, with the routing in force (`valid.value.routing` or the redirect) and `changeId` only when defined; publish the unit's events with `publishAfterCommit` after `transact`. In `values.ts`, add a compile-time assertion that `RoutingDecision` and `RoutedDecision` are equal, e.g. `type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false; const routedDecisionMatches: Same<RoutingDecision, RoutedDecision> = true; void routedDecisionMatches;`.
- [ ] **Step 3:** Run `bun test packages/inputs` → PASS (existing routing tests unchanged).
- [ ] **Step 4:** `bun run check`; commit `feat(inputs): publish message.routed for routing records and redirects`.

---

## Task 4: Acknowledge and delivery events — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `packages/inputs/src/server/input-events.ts`, `packages/inputs/src/server/input-events.test.ts`
- Modify: `packages/inputs/src/domain/values.ts`, `packages/inputs/src/server/acknowledge.ts`, `packages/inputs/src/server/deliver.ts`, `packages/inputs/src/testing.ts`

**Interfaces:** Consumes `EventPayloads["input.state-changed"]`, `InputStateChange`. Produces `InputRef`, `inputStateChanged`, `failOnceMarkDelivered(repos, failOnCall)`.

- [ ] **Step 1:** Add `InputRef` to `domain/values.ts` (the store returns it in Task 5) and create `input-events.ts` exporting `inputStateChanged` (see Contracts). In `input-events.test.ts`, write "Refused or repeated changes publish nothing" for acknowledge (still-queued instruction acknowledged → no `input.state-changed`) and "delivered instruction acknowledged twice publishes one `acknowledged` event with its session". Run `bun test packages/inputs/src/server/input-events.test.ts` → FAIL.
- [ ] **Step 2:** In `acknowledge.ts`, `uow.recordEvent(inputStateChanged(deps, input, input.sessionId, "acknowledged"))` only when the update runs (not on `already`), and `publishAfterCommit` the unit's events after `transact`. Run → PASS.
- [ ] **Step 3:** Tests: delivering two Inputs to a running session publishes two `delivered` events in order; "Events follow commit" with `failOnceMarkDelivered(repos, 2)` → one `delivered` event for the first Input; a delivery that hands nothing (idle session, waking not allowed) publishes nothing; a throwing `input.state-changed` handler leaves the delivery result `ok`; "Handler may deliver again" (a handler subscribed to `input.state-changed` awaits `delivery.deliver(s, { wake: true })` on the same session once; the outer `deliver` resolves). Run → FAIL.
- [ ] **Step 4:** In `deliver.ts`: `deliverQueued` owns `const events: DomainEvent[] = []`, passes it to `deliverBatch(deps, span, s, opts, events)` and on to `recordDelivered`, which records the event in the unit when `markDelivered` returned `true` and pushes the committed unit's `events` into the array. Wrap `chains.run` in `try { return await … } finally { await publishAfterCommit(deps.bus, events, deps.logger) }` inside the traced callback, so committed events are published on success, early return and throw. Add `failOnCall = 1` to `failOnceMarkDelivered` in `testing.ts` (existing one-argument calls unchanged). Run → PASS.
- [ ] **Step 5:** `bun run check`; commit `feat(inputs): publish input.state-changed for acknowledgement and delivery`.

---

## Task 5: Read and transfer events — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Hard
**Blocked by:** Task 4

**Files:**
- Modify: `packages/inputs/src/store/input-repository.ts`, `packages/inputs/src/server/read-tracking.ts`, `packages/inputs/src/server/transfer.ts`, `packages/inputs/src/server/input-delivery.ts`
- Test: `packages/inputs/src/store/input-repository.test.ts`, `packages/inputs/src/server/input-events.test.ts`

**Interfaces:** Consumes `InputRef`, `inputStateChanged` from Task 4. Produces modified `markRead`/`transfer` (see Contracts), `PendingPublishes`, `watchReads(deps, chains, pending, s)`.

- [ ] **Step 1:** Update the repository tests at `input-repository.test.ts` (`markRead` and `transfer` expectations) to `InputRef[]` (`{ id, projectId: P1 }`). Run → FAIL. Select `project_id` with `id` in the queries `markRead` and `transfer` already run and return refs; in `transfer.ts` keep returning ids (`moved.map((r) => r.id)`). Run `bun test packages/inputs` → PASS.
- [ ] **Step 2:** Tests in `input-events.test.ts`: a waking Input on a watched idle session publishes one `read` event once the turn starts; a steered Input publishes `read` when the turn completes; after a failing `markRead` nothing is published. Assert after `await t.delivery.settled(s)`. Run → FAIL.
- [ ] **Step 3:** In `input-delivery.ts`, add `PendingPublishes` (`track(s, p: Promise<void>): void`, `settled(s): Promise<void>` awaiting a snapshot of the session's set; entries removed when they settle; design D5) and make `settled: (s) => chains.run([s], async () => undefined).then(() => pending.settled(s))`. In `read-tracking.ts`, `watchReads(deps, chains, pending, s)`: `recordReads` records one event per marked ref inside the unit and returns the unit's events; the listener does `pending.track(s, chains.run([s], () => recordReads(...)).then((events) => publishAfterCommit(deps.bus, events, deps.logger)).catch(() => undefined))`. Run → PASS.
- [ ] **Step 4:** Tests "Transfer publishes per moved Input" (two `transferred` events with session `s-2` and project `p-1`, none for the read Input) and extend "Refused or repeated changes publish nothing" with a transfer onto itself publishing nothing. Run → FAIL. In `transfer.ts`, the chain step records one event per moved ref with `sessionId = to` and returns `{ moved, events }`; publish after `chains.run` resolves. Run → PASS.
- [ ] **Step 5:** Test "Lifecycle publishes one event per transition": watched running session `s-1`, instruction enqueued, delivered, turn completes, acknowledged twice → events filtered to the input id are `input.queued`, then `input.state-changed` `delivered`, `read`, `acknowledged`, each with `s-1`. Run → PASS (no new code expected).
- [ ] **Step 6:** `bun run check` → all green; commit `feat(inputs): publish input.state-changed for reads and transfers`.

---

## Scenario → test

**domain-contracts**
- Catalog is closed and complete → `packages/contracts/src/events/catalog.test.ts` "lists the 28 types in catalog order without duplicates"
- Payloads carry their subjects → `catalog.test.ts` `samples` record (type-checked against `EventPayloads`)
- Handlers switch exhaustively → `catalog.test.ts` `describeType` with `@ts-expect-error` (unchanged)
- Workflow outcome events → `catalog.test.ts` existing test (unchanged)
- Input and routing events → `catalog.test.ts` "Input and routing events"

**inputs**
- Session list in one query → `packages/inputs/src/server/input-list.test.ts` "Session list in one query"
- State filter → `input-list.test.ts` "State filter"
- Project list → `input-list.test.ts` "Project list"
- Empty state filter → `input-list.test.ts` "Empty state filter"
- Twenty messages in two queries → `packages/inputs/src/server/routing-list.test.ts` "Twenty messages in two queries"
- Missing records → `routing-list.test.ts` "Missing records"
- Records of another project are not returned → `routing-list.test.ts` "Records of another project are not returned"
- Lifecycle publishes one event per transition → `packages/inputs/src/server/input-events.test.ts` "Lifecycle publishes one event per transition" (Task 5)
- Transfer publishes per moved Input → `input-events.test.ts` "Transfer publishes per moved Input"
- Refused or repeated changes publish nothing → `input-events.test.ts` "Refused or repeated changes publish nothing" (acknowledge and delivery parts in Task 4, transfer part added in Task 5)
- Events follow commit → `input-events.test.ts` "Events follow commit"
- Handler may deliver again → `input-events.test.ts` "Handler may deliver again"
- Record and redirect publish → `packages/inputs/src/server/routing-log.test.ts` "Record and redirect publish"
- Refused routing publishes nothing → `routing-log.test.ts` "Refused routing publishes nothing"

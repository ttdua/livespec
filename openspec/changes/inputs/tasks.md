## 1. Package scaffold and domain rules

Blocked by: none

- [x] 1.1 Create `packages/inputs` (`@livespec/inputs`) from `packages/sample`, with `@livespec/contracts`, `@livespec/store` and `kysely` 0.29.9 as exact dependencies, entries `.` and `./testing`, and listed in the root `devDependencies`; add an entries test in `tests/repo/inputs-entries.test.ts`
- [x] 1.2 Add the repository guard `tests/repo/inputs-guard.test.ts` (pattern of `tests/repo/projects-guard.test.ts`) keeping `src/domain/` pure
- [x] 1.3 Domain values: Input classes, states, `Input`, transitions, error codes; `validateNewInput` (class, text, idempotency key rules) with tests
- [x] 1.4 Domain rules: `wakes(class)`, `acknowledgeDecision(input)` and the transfer filter (`queued`/`delivered` move, `read`/`acknowledged` stay) with tests
- [x] 1.5 Routing domain: decisions, `validateRouting` (decision, reason, evidence, `attach` needs a change) and `currentRouting(record)` with tests

## 2. Store tables and repositories

Blocked by: 1

- [x] 2.1 Schema types and migration module `inputs` (`inputs`, `input_transitions`, `routing_records`, `routing_redirects`); migration test on `createTestStore`
- [x] 2.2 `InputRepository` (insert-or-get by key, find, list by session and state in position order, set state with transition, transfer, history) with tests on the real test store
- [x] 2.3 `RoutingRepository` (insert, find with redirects, append redirect) with tests on the real test store

## 3. InputQueue service

Blocked by: 2

- [x] 3.1 `createInputQueue` with `enqueue` (validation, idempotency, `input.queued` after commit) and `get`/`history`
- [x] 3.2 `hasWakingInput(sessionId)`
- [x] 3.3 `acknowledge(inputId)` with its refusals and no-op repeat
- [x] 3.4 Spans and refusal codes through `traced`; test-support helpers in `src/testing.ts`

## 4. InputDelivery against the agent session port

Blocked by: 3

- [ ] 4.1 `createInputDelivery` with per-session serialization and `deliver(sessionId, { wake })`: running steer, idle wake rule, notice-only and `wake: false` hold, closed session, port error stops the batch
- [ ] 4.2 Never twice: repeated and concurrent delivery, crash between send and record
- [ ] 4.3 `watch(sessionId)`: read at turn start and on completed turn end, nothing on interrupted or failed, failures logged not thrown
- [ ] 4.4 `transfer(from, to)` on both session chains with `same-session` refusal; replacement end to end (transfer then deliver once, in order) and restart test (close and reopen the store)

## 5. RoutingLog service

Blocked by: 3, 4

- [ ] 5.1 `createRoutingLog` with `record` (`invalid-routing`, `already-routed`), `redirect` (`routing-not-found`) and `get` with `current`, spans through `traced`

## 6. Composition root wiring

Blocked by: 3, 5

- [ ] 6.1 Add `InputsTables` to `AppDatabase`, `InputQueueToken` and `RoutingLogToken` in `tokens.ts`; bind both in `wire.ts`; run `inputsMigrations` in `compose.ts`; add `@livespec/inputs` to `apps/web/package.json`
- [ ] 6.2 Extend `tests/web/composition/wire.test.ts` and `compose.test.ts` for the modified *Composition root* scenarios; run `bun run check`

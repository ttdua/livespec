## 1. Catalog events

Blocked by: none

- [x] 1.1 Add `input.state-changed` and `message.routed` payloads to `EventPayloads` and `EVENT_TYPE_KEYS` in `packages/contracts/src/events/catalog.ts`, with the decision union declared in contracts (design D6)
- [x] 1.2 Update `packages/contracts/src/events/catalog.test.ts`: 28 types, sample payloads, and the "Input and routing events" scenario

## 2. List reads

Blocked by: none

- [x] 2.1 Add a query-counting helper to `packages/inputs/src/testing.ts` (a `KyselyPlugin` counter on `db.withPlugin`, as in `packages/mcp-library/src/server/queries.test.ts`), and let `setupInputs` accept the counted db
- [x] 2.2 Tests then `InputRepository.listByProject(p, states)` in `packages/inputs/src/store/input-repository.ts` (one query, position order, empty states → no query)
- [x] 2.3 Tests then `InputQueue.list(scope, { states? })` in `packages/inputs/src/server/input-queue.ts`, span `inputs.list` with `inputs.count`: the four "List Inputs of a scope" scenarios
- [x] 2.4 Move the record row mapping of `RoutingRepository.find` into one helper and add `findMany(p, messageIds)` (records query, then redirects query only if a record matched) in `packages/inputs/src/store/routing-repository.ts`
- [x] 2.5 Tests then `RoutingLog.list(p, messageIds)` in `packages/inputs/src/server/routing-log.ts`, span `routing.list`: the three "List routing records" scenarios

## 3. Routing events

Blocked by: 1, 2

- [x] 3.1 Tests then record one `message.routed` in the unit on a successful record and redirect, published with `publishAfterCommit` (`packages/inputs/src/server/routing-log.ts`); add `ids` and `bus` to `RoutingDeps`
- [x] 3.2 Cover the "Routing events" scenarios; existing routing tests still pass

## 4. Acknowledge and delivery events

Blocked by: 1, 2

- [ ] 4.1 Add the `input.state-changed` event builder in `packages/inputs/src/server/input-events.ts`
- [ ] 4.2 Tests then events for `acknowledge` (`packages/inputs/src/server/acknowledge.ts`), none for a repeat or a refusal
- [ ] 4.3 Tests then events for delivery (`packages/inputs/src/server/deliver.ts`), collected through the chain step and published after it, including the partial-failure case and a throwing handler (design D5)
- [ ] 4.4 Test that a handler starting a delivery on the same session completes ("Handler may deliver again")

## 5. Read and transfer events

Blocked by: 4

- [ ] 5.1 Change `markRead` and `transfer` in `packages/inputs/src/store/input-repository.ts` to return `{ id, projectId }` per Input (design D4); adapt the repository tests and `transfer.ts` (it still returns ids)
- [ ] 5.2 Tests then events for read recording (`packages/inputs/src/server/read-tracking.ts`), published after the chain step, with `settled(s)` waiting for them (design D5)
- [ ] 5.3 Tests then events for transfer (`packages/inputs/src/server/transfer.ts`), published after the chain step
- [ ] 5.4 Test the full lifecycle scenario and run `bun run check`

## 1. App event catalog

Blocked by: none

- [x] 1.1 Add `packages/contracts/src/events/app-catalog.ts` with `AppEventPayloads`, `AppEventType`, `AppEventOf<T>`, `AppEvent`, `APP_EVENT_TYPES` and `BusEvent`, plus a type-level assertion that app and domain type names are disjoint; export it from the root entry (`src/index.ts`)
- [x] 1.2 Add `app-catalog.test.ts`: closed and complete list, disjoint from `EVENT_TYPES`, payload samples, no `projectId` (`@ts-expect-error`), no mix-up with `DomainEvent` in either direction, exhaustive switch over `AppEvent["type"]`

## 2. EventBus delivers app events

Blocked by: 1

- [ ] 2.1 Extend the `EventBus` port (`events/port.ts`) with the app-type `subscribe` overload and `publish(readonly BusEvent[])`
- [ ] 2.2 Update `Subscriptions` (`events/deliver.ts`) to match typed subscriptions by type and keep `"*"` project-only; update `InMemoryEventBus` (`published: readonly BusEvent[]`) and the system bus
- [ ] 2.3 Extend the `EventBus` contract suite (`testing/event-bus.ts`) and `EventBusSubject` with `appEvent(type, payload)` and the app event cases; supply `appEvent` in `events/fake.test.ts` and `system/event-bus.test.ts`; add the fake's "records app events" test
- [ ] 2.4 Widen `publishAfterCommit` (`app/publish.ts`) to `readonly BusEvent[]` and add the app event test to `app/publish.test.ts`

## 3. Store records app events

Blocked by: 2

- [ ] 3.1 Add `recordAppEvent(event: AppEvent)` to `UnitOfWork` and `appEvents: readonly AppEvent[]` to `TransactResult` in `packages/store/src/transaction.ts`, kept out of projectors
- [ ] 3.2 Add tests to `packages/store/src/transaction.test.ts`: app events returned separately in order, rollback exposes none and publishes nothing, committed app event reaches its subscriber via `publishAfterCommit` and `InMemoryEventBus`, projectors not called for app events only, channels cannot be mixed up (`@ts-expect-error`)
- [ ] 3.3 Run `bun run check` green

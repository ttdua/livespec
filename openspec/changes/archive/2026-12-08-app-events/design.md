## Context

`packages/contracts/src/events/catalog.ts` defines `EventOf<T>` with a required `projectId`, the closed `EventPayloads` map and `EVENT_TYPES`. `EventBus` (`events/port.ts`) types `subscribe` and `publish` over `DomainEvent`. Both `InMemoryEventBus` (`events/fake.ts`) and the system bus (`system/event-bus.ts`) delegate to `Subscriptions.deliver` (`events/deliver.ts`), so ordering and failure rules live in one place. `publishAfterCommit` (`app/publish.ts`) wraps `publish` with logging. In `packages/store/src/transaction.ts`, `transact` collects `recordEvent` calls typed by the generic `E`, runs the attached projectors before commit, and returns `{ value, events, enqueuedEffects }`. The store already depends on `@livespec/contracts` (`Tracer`). See brainstorm.md for the intent and the chosen approach (one bus, two typed catalogs).

## Goals / Non-Goals

**Goals:**
- App events are distinct from project events at the type level, in both directions.
- The existing bus delivers app events through the same `Subscriptions.deliver` loop.
- The store returns app events after commit and discards them on rollback.

**Non-Goals:**
- Emitting events, new composition-root tokens, and changes to projectors or to project event payloads.

## Decisions

1. **The app catalog lives in its own module** (`events/app-catalog.ts`), exported from the root entry next to `catalog.ts`: `AppEventPayloads`, `AppEventType`, `AppEventOf<T>`, `AppEvent` and `APP_EVENT_TYPES`. It uses the same `satisfies Record<…, true>` key-object pattern as `EVENT_TYPES`, so the list stays complete. It also has a type-level assertion that `AppEventType` and `EventType` share no name. A shared `BusEvent = DomainEvent | AppEvent` alias names what the bus carries. *Why not one catalog with an optional `projectId`:* that would break the "cannot be mixed up" criterion (brainstorm, Alternative C).
2. **Payload types reuse the kernel's branded `AgentId`.** `modelId` and `connectionKey` stay plain strings. `connectionKey` is the opaque forge account key (`github:<host>:<user>`), owned by `@livespec/forge`. *Why:* contracts must not depend on feature packages.
3. **`EventBus` gets an overload set** with three `subscribe` signatures: project type, app type and `"*"` (project events only). `publish` accepts `readonly BusEvent[]`. *Why the wildcard stays project-only:* existing wildcard handlers are typed `DomainEvent`, and some read `projectId`. Widening the wildcard would change their type and deliver events they do not know.
4. **Matching in `Subscriptions`.** A typed subscription matches on `type` equality. A `"*"` subscription matches only events whose type is not an app type, checked against a `Set` built from `APP_EVENT_TYPES`. The delivery loop, the snapshot and the failure handling are unchanged, so the ordering and failure rules are identical by construction.
5. **`InMemoryEventBus.published`** becomes `readonly BusEvent[]` and records both kinds in publish order. The current tests only read `id`, `type` and `toMatchObject`, which stay valid.
6. **Contract suite.** `EventBusSubject` gains `appEvent(type, payload)`, which builds an app event without a project. The suite adds these cases:
   - an app event reaches a subscriber of its type only;
   - the wildcard does not receive app events;
   - mixed project and app events are delivered in array order;
   - a failing app handler is isolated.

   Both subject factories (fake and system) supply `appEvent`.
7. **Store: a separate, concrete channel.** `UnitOfWork` gains `recordAppEvent(event: AppEvent)`, and `TransactResult` gains `appEvents: readonly AppEvent[]`. The type is the concrete contracts type, not a new generic. *Why:* the store already imports contracts types, and a concrete type makes `recordAppEvent(domainEvent)` and `recordEvent(appEvent)` (with `E = DomainEvent`) fail the typecheck. A generic parameter would add a fourth type argument to every explicit `transact<…>` call for no gain. Projectors still receive only `events`, and they are still skipped when the unit recorded no project event.
8. **Publishing order.** A caller that records both kinds publishes `[...events, ...appEvents]` in one `publishAfterCommit` call. `publishAfterCommit(bus, events: readonly BusEvent[], logger)` keeps its logging behaviour. No helper is added for the concatenation, because no caller exists yet.

## Risks / Trade-offs

- [The wildcard silently ignores app events, and a future "log every event" subscriber misses them] → The spec states the rule. Such a subscriber subscribes to each app type in `APP_EVENT_TYPES`.
- [The type names of the two catalogs collide later] → The type-level disjointness assertion fails the typecheck. The runtime wildcard filter relies on that.
- [A caller forgets to publish `appEvents`] → The result field is separate and named. The emitting changes test their publication with `InMemoryEventBus.published`.

## Migration Plan

None. All changes are additive and type-compatible with existing callers. Rollback is a revert.

## Open Questions

None.

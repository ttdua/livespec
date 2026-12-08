# App Events Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`specs/domain-contracts/spec.md`, `specs/sqlite-store/spec.md`) and `design.md`.

**Goal:** Add app events, which are domain events for app-level data and carry no project. They travel on the existing `EventBus`, and the store's transaction helper returns them after commit.

**Architecture:** A second closed catalog in `@livespec/contracts` (`events/app-catalog.ts`) defines the app events. `EventBus` gets an app-type `subscribe` overload, and `publish` accepts `BusEvent = DomainEvent | AppEvent`. Delivery stays in the shared `Subscriptions.deliver` loop, and only the matching rule changes: `"*"` stays project-only. `@livespec/store`'s `transact` adds a separate, concretely typed `recordAppEvent` channel and an `appEvents` result list. Projectors never see app events.

**Tech Stack:** TypeScript, Bun (`bun test`), Kysely (store), oxlint and oxfmt.

## Global Constraints

- Bun only (`bun`, `bunx`). No new dependency and no schema migration.
- English for code, comments and commits. Every test is written first (TDD).
- Exact payloads: `app.settings-changed { version: number; changed: readonly string[] }`, `pools.changed { scope: "orchestrator" | "worker"; agentId?: AgentId; modelId?: string }`, `forge.connection-changed { connectionKey: string }`.
- Existing callers of `EventBus`, `publishAfterCommit` and `transact` must compile unchanged, and existing tests must stay green.
- Gate: `bun run check`.

## Review Focus

1. A wildcard subscriber publishes a mixed list and must not receive an app event. The contract case "wildcard does not receive app events" in Task 2 covers this.
2. A mixed project and app list must keep array order across both kinds. The contract case "mixed events keep array order" in Task 2 covers this.
3. A unit records only app events: the projectors must not be called, and `events` is `[]`. The Task 3 test "app events do not reach projectors" covers this.
4. Rollback after `recordAppEvent`: the rejected `transact` must leave nothing to publish. The Task 3 test "rollback discards app events" covers this.
5. `InMemoryEventBus.published` with both kinds: order is kept and existing `toMatchObject` checks still compile. The Task 2 fake test covers this, together with a full `bun run typecheck`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `AppEventPayloads` | new | `{ "app.settings-changed": { readonly version: number; readonly changed: readonly string[] }; "pools.changed": { readonly scope: "orchestrator" \| "worker"; readonly agentId?: AgentId; readonly modelId?: string }; "forge.connection-changed": { readonly connectionKey: string } }` | yes |
| `AppEventType` | new | `keyof AppEventPayloads` | yes |
| `AppEventOf<T extends AppEventType>` | new | `{ readonly id: EventId; readonly type: T; readonly occurredAt: Date; readonly payload: AppEventPayloads[T] }` | yes |
| `AppEvent` | new | `{ [T in AppEventType]: AppEventOf<T> }[AppEventType]` | yes |
| `APP_EVENT_TYPES` | new | `readonly AppEventType[]`, in the order `app.settings-changed`, `pools.changed`, `forge.connection-changed` | yes |
| `BusEvent` | new | `DomainEvent \| AppEvent` | yes |
| `EventBus` | modified | `subscribe<T extends EventType>(type: T, h: EventHandler<EventOf<T>>): () => void; subscribe<T extends AppEventType>(type: T, h: EventHandler<AppEventOf<T>>): () => void; subscribe(type: "*", h: EventHandler<DomainEvent>): () => void; publish(events: readonly BusEvent[]): Promise<PublishReport>` | yes |
| `Subscriptions` | modified | `subscribe(type: EventType \| AppEventType \| "*", h: EventHandler<BusEvent>): () => void; deliver(events: readonly BusEvent[], onEach?: (e: BusEvent) => void): Promise<PublishReport>` | no (internal) |
| `InMemoryEventBus.subscribe` / system bus `subscribe` (implementation signature) | modified | the three `EventBus` overloads, then `subscribe(type: EventType \| AppEventType \| "*", h: EventHandler<never>)` forwarding `h as EventHandler<BusEvent>` to `Subscriptions`. Deviation during apply: `EventHandler<BusEvent>` raises TS2394 against the overloads | no (internal) |
| `InMemoryEventBus.published` | modified | `readonly BusEvent[]` | yes |
| `EventBusSubject` | modified | adds `appEvent<T extends AppEventType>(type: T, payload: AppEventPayloads[T]): AppEventOf<T>` | yes (`testing` entry) |
| `publishAfterCommit` | modified | `(bus: EventBus, events: readonly BusEvent[], logger: Logger) => Promise<void>` | yes (`app` entry) |
| `UnitOfWork<DB, E>` | modified | adds `recordAppEvent(event: AppEvent): void` | yes |
| `TransactResult<T, E>` | modified | adds `readonly appEvents: readonly AppEvent[]` | yes |

---

## Task 1: App event catalog — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `packages/contracts/src/events/app-catalog.ts`
- Create: `packages/contracts/src/events/app-catalog.test.ts`
- Modify: `packages/contracts/src/index.ts` (add `export * from "./events/app-catalog.ts";` after `catalog.ts`)

**Interfaces:**
- Produces: `AppEventPayloads`, `AppEventType`, `AppEventOf`, `AppEvent`, `APP_EVENT_TYPES`, `BusEvent` (see Contracts).

- [ ] **Step 1: Write the failing test** `app-catalog.test.ts`. It follows the pattern in `catalog.test.ts`:
  - `samples: { [T in AppEventType]: AppEventPayloads[T] }` with `{ version: 2, changed: ["projectsRoot"] }`, `{ scope: "worker", agentId: idOf("agent", "agent-1"), modelId: "m" }` and `{ connectionKey: "github:github.com:octo" }`; also a `pools.changed` sample `{ scope: "orchestrator" }` with no optional fields.
  - Test `"lists the 3 app types in catalog order without duplicates"`: `expect(APP_EVENT_TYPES).toEqual(["app.settings-changed", "pools.changed", "forge.connection-changed"])`, a `Set` size of 3, and `APP_EVENT_TYPES.filter((t) => (EVENT_TYPES as readonly string[]).includes(t))` equal to `[]`.
  - Test `"app events carry no project"`: build `AppEventOf<"app.settings-changed">` with `id`, `type`, `occurredAt` and `payload`, assign it to `const asApp: AppEvent` and expect `"projectId" in asApp` to be `false`, then `// @ts-expect-error app events have no project` on `asApp.projectId`.
  - Test `"project and app events are not interchangeable"`: `// @ts-expect-error` on `const d: DomainEvent = appEvent` and on `const a: AppEvent = domainEvent`, where `domainEvent` is a `change.started` sample.
  - A module-level `describeAppType(e: AppEvent)` that handles two types, with `// @ts-expect-error "forge.connection-changed" is not handled` on `assertNever(e.type)`. Test `"switch handles listed app types"` calls it on the `app.settings-changed` sample and expects `"app.settings-changed"`, so lint sees it used.
- [ ] **Step 2: Run** `bun test packages/contracts/src/events/app-catalog.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `app-catalog.ts` with the Contracts shapes. Build `APP_EVENT_TYPES` from an `APP_EVENT_TYPE_KEYS` object `as const satisfies Record<AppEventType, true>`, as `catalog.ts` does. Add the disjointness check as an exported-free type assertion: `type Disjoint = Extract<AppEventType, EventType> extends never ? true : never; const disjoint: Disjoint = true; void disjoint;`. Add `export type BusEvent = DomainEvent | AppEvent;`. Add the root entry export.
- [ ] **Step 4: Run** `bun test packages/contracts/src/events/app-catalog.test.ts && bun run typecheck`. Expected: PASS, with no unused `@ts-expect-error`.
- [ ] **Step 5: Commit** `feat(contracts): add app event catalog`.

---

## Task 2: EventBus delivers app events — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `packages/contracts/src/events/port.ts`, `events/deliver.ts`, `events/fake.ts`, `system/event-bus.ts`, `testing/event-bus.ts`, `app/publish.ts`
- Test: `packages/contracts/src/events/fake.test.ts`, `system/event-bus.test.ts`, `app/publish.test.ts`

**Interfaces:**
- Consumes: `AppEvent`, `AppEventOf`, `AppEventType`, `AppEventPayloads`, `APP_EVENT_TYPES` and `BusEvent` from Task 1.
- Produces: the modified `EventBus`, `Subscriptions`, `InMemoryEventBus.published`, `EventBusSubject` and `publishAfterCommit` (see Contracts).

- [ ] **Step 1: Write the failing contract cases** in `testing/event-bus.ts`. Add `appEvent` to `EventBusSubject`, then add these cases inside `describeEventBusContract`:
  - `"app event reaches subscribers of its type only"`: handlers on `pools.changed`, on `forge.connection-changed` and on `"*"`. Publish one `pools.changed` app event. Expect only the first handler to have it.
  - `"wildcard does not receive app events"`: a `"*"` handler. Publish `[change.started, app.settings-changed]`. Expect the wildcard to receive only the project event.
  - `"mixed events keep array order"`: a handler on `change.started` and on `app.settings-changed` that pushes ids into one array. Publish `[c1, a1, c2]`. Expect `[c1.id, a1.id, c2.id]` and `report.delivered === 3`.
  - `"failing app handler is isolated"`: two handlers on `forge.connection-changed`, the first of which throws. Expect the second to receive the event, `report.delivered === 1` and `failures[0].eventId === e.id`.

  In `fake.test.ts` and `system/event-bus.test.ts`, the `subject()` gains `appEvent: (type, payload) => ({ id: idOf("event", \`event-${++n}\`), type, occurredAt, payload })`, sharing the counter `n`. Add to `fake.test.ts`: `"records app events"`, which publishes a domain event and then an app event and expects `published` to equal `[d, a]`. Add to `app/publish.test.ts`: `"app events are published"`, using `InMemoryEventBus`, a `pools.changed` subscriber and a recording logger. Expect the handler to have the event and no `warn` entries.
- [ ] **Step 2: Run** `bun test packages/contracts`. Expected: FAIL (type errors on `appEvent`, and the subscribe overload missing).
- [ ] **Step 3: Implement** the port overloads and `publish(readonly BusEvent[])` in `port.ts`. In `deliver.ts`, widen the subscription type to `EventType | AppEventType | "*"` and the handler type to `EventHandler<BusEvent>`. Change the match to `s.type === "*" ? !APP_TYPES.has(event.type) : s.type === event.type`, where `APP_TYPES = new Set<string>(APP_EVENT_TYPES)` is a module constant. In `fake.ts` and `system/event-bus.ts`, declare the three `EventBus` `subscribe` overloads on the class, then one implementation signature `subscribe(type: EventType | AppEventType | "*", h: EventHandler<BusEvent>)`, so callers holding the concrete class keep precise handler types (for example `e.projectId` on a `project.added` handler). `publish` takes `readonly BusEvent[]`, and `published` is a `BusEvent[]`. Add to `fake.test.ts` a type-level line: `new InMemoryEventBus().subscribe("project.added", (e) => void e.projectId)`. In `publish.ts`, change the `events` parameter to `readonly BusEvent[]`.
- [ ] **Step 4: Run** `bun test packages/contracts && bun run typecheck`. Expected: PASS, and all consumers outside contracts still typecheck.
- [ ] **Step 5: Commit** `feat(contracts): deliver app events on the EventBus`.

---

## Task 3: Store records app events — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** Task 2 (the subscriber test publishes app events through `publishAfterCommit`. Task 1 is covered transitively.)

**Files:**
- Modify: `packages/store/src/transaction.ts`
- Test: `packages/store/src/transaction.test.ts`

**Interfaces:**
- Consumes: `AppEvent` and `DomainEvent` from `@livespec/contracts`; `InMemoryEventBus` from `@livespec/contracts/fakes`; `publishAfterCommit` from `@livespec/contracts/app`; `noopLogger` from `@livespec/contracts/fakes` (the store already depends on `@livespec/contracts`).
- Produces: `UnitOfWork.recordAppEvent` and `TransactResult.appEvents` (see Contracts).

- [ ] **Step 1: Write the failing tests** in `transaction.test.ts`, using a helper `appEvent(type, payload)` that builds an `AppEvent`:
  - `"returns app events separately in recording order"`: the unit records one `TestEvent` and then app events `a1` and `a2`. Expect `events` to have length 1 and `appEvents` to equal `[a1, a2]`.
  - `"rollback discards app events and publishes nothing"`: a `pools.changed` subscriber on an `InMemoryEventBus`. A local `commitAndPublish(work)` helper does `const r = await transact(db, clock, work); await publishAfterCommit(bus, r.appEvents, noopLogger);`, the caller pattern the emitting changes use. Run it with a unit that records `a1` and throws `boom`. Expect it to reject with `boom`, the subscriber to have no calls, and `bus.published` to equal `[]`. The same helper is used in the next test, so the two tests share one caller path.
  - `"committed app event reaches its subscriber"`: `commitAndPublish` with a unit that records `a1` and returns. Expect the subscriber to have received `[a1]`.
  - `"app events do not reach projectors"`: attach a spy projector. The unit records only `a1`. Expect zero calls and `events` equal to `[]`.
  - Type-only test `"channels cannot be mixed up"`: in a unit typed `UnitOfWork<Database, DomainEvent>`, put `// @ts-expect-error` on `uow.recordEvent(a1)` and on `uow.recordAppEvent(domainEvent)`. The unit then throws to roll back, and the test expects the rejection.
- [ ] **Step 2: Run** `bun test packages/store/src/transaction.test.ts`. Expected: FAIL (`recordAppEvent` and `appEvents` are missing).
- [ ] **Step 3: Implement** in `transaction.ts`: `const appEvents: AppEvent[] = []`, `recordAppEvent: (event) => { appEvents.push(event); }`, and return `{ value, events, appEvents, enqueuedEffects }`. Leave the projector call unchanged (it uses `events` only). Update the doc comment.
- [ ] **Step 4: Run** `bun test packages/store && bun run check`. Expected: every step green.
- [ ] **Step 5: Commit** `feat(store): record app events in units of work`.

---

## Scenario → test

**domain-contracts › App event catalog**
- App payloads → `app-catalog.test.ts` `samples` typed by `AppEventPayloads` (typecheck)
- App catalog is closed and complete → `app-catalog.test.ts` "lists the 3 app types in catalog order without duplicates"
- App events carry no project → `app-catalog.test.ts` "app events carry no project"
- Project and app events are not interchangeable → `app-catalog.test.ts` "project and app events are not interchangeable"
- App handlers switch exhaustively → `app-catalog.test.ts` `describeAppType` `@ts-expect-error`

**domain-contracts › EventBus delivery**
- Delivery follows order → existing contract case "delivery follows event then subscription order"
- Type filter and wildcard → existing contract case "type filter and wildcard"
- Unsubscribed handler receives nothing → existing contract case "unsubscribed handler receives nothing"
- App event reaches subscribers of its type → contract case "app event reaches subscribers of its type only" (together with "wildcard does not receive app events")
- Mixed events keep array order → contract case "mixed events keep array order"
- Failing app handler is isolated → contract case "failing app handler is isolated"
- Fake records app events → `fake.test.ts` "records app events"
- System bus passes the contract suite → `system/event-bus.test.ts` and `events/fake.test.ts` running `describeEventBusContract`

**domain-contracts › Publish after commit**
- Clean publish logs nothing → existing `publish.test.ts` case
- Rejected publish is logged, not thrown → existing `publish.test.ts` "a rejecting bus is logged as one warning and never thrown"
- Handler failure is logged, not thrown → existing `publish.test.ts` "a failing handler is logged and never thrown"
- Empty events are not published → existing `publish.test.ts` case
- App events are published → `publish.test.ts` "app events are published"

**sqlite-store › Transaction helper with event collection**
- Committed work returns events → existing "commits and returns value and events in order"
- Committed work returns app events separately → "returns app events separately in recording order"
- Committed work lists its new effects → existing "lists only newly added effects"
- Rolled-back work discards writes and events → existing "rolls back writes, events and effects when the unit throws"
- Rolled-back work publishes no app event → "rollback discards app events and publishes nothing"
- Committed app event reaches its subscriber → "committed app event reaches its subscriber"
- App events do not reach projectors → "app events do not reach projectors"
- Channels cannot be mixed up → "channels cannot be mixed up" (`@ts-expect-error`)
- Projectors run before commit → existing "projectors run before commit with the unit's trx and events"
- Failing projector rolls back the unit → existing "a failing projector rolls the unit back"
- No events, no projector call → existing "no events, no projector call"
- Attaching twice appends → existing "attaching twice appends"
- Projectors are per handle → existing "projectors are per handle"

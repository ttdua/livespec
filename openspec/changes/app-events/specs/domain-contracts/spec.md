## ADDED Requirements

### Requirement: App event catalog
The root entry SHALL define every app event (app-level data, no project) as `{ id, type, occurredAt, payload }` discriminated by `type`, without `projectId`, export `AppEvent` as the union of a closed catalog separate from the domain event catalog and `APP_EVENT_TYPES` listing its types, and give each type the payload below. App and domain event type names MUST be disjoint. A change that needs another app event MUST add it to this catalog and this requirement.

#### Scenario: App payloads
- **WHEN** the app payload types are read
- **THEN** `app.settings-changed` has `version` (the new app settings version) and `changed` (the names of the changed app settings); `pools.changed` has `scope` (`orchestrator` or `worker`) and optional `agentId` and `modelId` (the pool entry concerned); `forge.connection-changed` has `connectionKey` (the opaque forge connection key)

#### Scenario: App catalog is closed and complete
- **WHEN** `APP_EVENT_TYPES` is read
- **THEN** it lists exactly `app.settings-changed`, `pools.changed` and `forge.connection-changed`, with no duplicates and none of them in `EVENT_TYPES`

#### Scenario: App events carry no project
- **WHEN** an `app.settings-changed` sample is built with `id`, `type`, `occurredAt` and `payload`, and code reads `projectId` from an `AppEvent`
- **THEN** the sample type-checks as an `AppEvent`, and reading `projectId` fails the typecheck

#### Scenario: Project and app events are not interchangeable
- **WHEN** an `AppEvent` is passed where a `DomainEvent` is expected, or a `DomainEvent` where an `AppEvent` is expected
- **THEN** the typecheck fails

#### Scenario: App handlers switch exhaustively
- **WHEN** a function switches over `AppEvent["type"]` with an exhaustiveness check and one app event type is not handled
- **THEN** the typecheck fails

## MODIFIED Requirements

### Requirement: EventBus delivery
`EventBus` SHALL expose `subscribe(type | "*", handler)`, returning a function that removes the subscription, and `publish(events)`, which accepts domain events and app events in one list and delivers them in array order to every matching handler in subscription order, awaiting each handler before the next. A handler subscribed to a domain event type or an app event type SHALL receive only events of that type. A handler subscribed to `"*"` SHALL receive every domain event and MUST NOT receive app events. The fake `InMemoryEventBus` SHALL also record every published event, domain or app, in order. The `system` entry SHALL provide `createEventBus()`, an in-process bus with the same delivery and failure behaviour that does not retain published events, and it SHALL pass the `EventBus` contract suite. The suite SHALL cover app events as well as domain events.

#### Scenario: Delivery follows order
- **WHEN** handlers A and B subscribe to `change.started` in that order and two `change.started` events are published together
- **THEN** the calls are A(event 1), B(event 1), A(event 2), B(event 2)

#### Scenario: Type filter and wildcard
- **WHEN** one handler subscribes to `change.started`, another to `"*"`, and a `change.paused` event is published
- **THEN** only the wildcard handler receives it

#### Scenario: Unsubscribed handler receives nothing
- **WHEN** a handler's unsubscribe function is called before an event is published
- **THEN** the handler is not called

#### Scenario: App event reaches subscribers of its type
- **WHEN** one handler subscribes to `pools.changed`, another to `forge.connection-changed`, another to `"*"`, and a `pools.changed` app event is published
- **THEN** only the `pools.changed` handler receives it

#### Scenario: Mixed events keep array order
- **WHEN** a handler subscribes to `change.started` and to `app.settings-changed`, and a list of a `change.started` event, an `app.settings-changed` event and a second `change.started` event is published
- **THEN** the handler is called with the three events in that order

#### Scenario: Failing app handler is isolated
- **WHEN** the first of two handlers subscribed to `forge.connection-changed` throws on an app event
- **THEN** the second handler still receives it and `publish` resolves with one failure naming that event id

#### Scenario: Fake records app events
- **WHEN** a domain event and then an app event are published on `InMemoryEventBus`
- **THEN** its record lists both, in that order

#### Scenario: System bus passes the contract suite
- **WHEN** `bun run test` runs
- **THEN** the `EventBus` contract suite, including its app event cases, runs against the bus returned by `createEventBus()` and against `InMemoryEventBus`, and passes

### Requirement: Publish after commit
`publishAfterCommit(bus, events, logger)` SHALL publish `events`, domain events and app events alike, on `bus` and MUST NOT throw. A rejected publish SHALL be logged once as the warning `event publish failed` with the event ids and the error; each handler failure in the publish report SHALL be logged as the warning `event handler failed` with its event id and error. An empty event list MUST NOT be published.

#### Scenario: Clean publish logs nothing
- **WHEN** `publishAfterCommit` publishes an event whose handlers all succeed
- **THEN** the bus receives the event and no warning is logged

#### Scenario: Rejected publish is logged, not thrown
- **WHEN** `publishAfterCommit` is called with one event on a bus whose `publish` rejects
- **THEN** it resolves, and exactly one `event publish failed` warning is logged with that event's id and the rejection error

#### Scenario: Handler failure is logged, not thrown
- **WHEN** `publishAfterCommit` publishes an event whose subscribed handler throws
- **THEN** it resolves, and one `event handler failed` warning is logged with that event's id and the error

#### Scenario: Empty events are not published
- **WHEN** `publishAfterCommit` is called with no events
- **THEN** the bus receives no publish call and nothing is logged

#### Scenario: App events are published
- **WHEN** `publishAfterCommit` is called with one app event and a handler subscribed to its type
- **THEN** the handler receives it and no warning is logged

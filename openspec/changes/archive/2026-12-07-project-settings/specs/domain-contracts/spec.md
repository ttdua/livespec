## MODIFIED Requirements

### Requirement: Domain event catalog
The root entry SHALL define every domain event as `{ id, type, occurredAt, projectId, payload }` discriminated by `type`, export `DomainEvent` as the union of a closed catalog and `EVENT_TYPES` listing its types, and give each type the payload below. A change that needs another event MUST add it to this catalog and this requirement.

#### Scenario: Catalog is closed and complete
- **WHEN** `EVENT_TYPES` is read
- **THEN** it lists exactly these 20 types, with no duplicates: `project.added`, `shaping.opened`, `shaping.approved`, `change.created`, `change.started`, `change.paused`, `change.resumed`, `change.interrupted`, `change.phase-entered`, `change.abandoned`, `change.merged`, `request.opened`, `request.answered`, `verify.finished`, `input.queued`, `session.created`, `session.ended`, `pull-request.checks-changed`, `doc.version-created`, `project.settings-changed`

#### Scenario: Payloads carry their subjects
- **WHEN** the payload types are read
- **THEN** `project.added` has `repo`; `shaping.opened` has `shapingId`; `shaping.approved` has `shapingId` and `changeIds`; `change.created` has `changeId`, `name` and optional `shapingId`; `change.started`, `change.paused`, `change.resumed`, `change.interrupted` and `change.abandoned` have `changeId`; `change.phase-entered` has `changeId`, `phaseId` and `phaseKind`; `change.merged` has `changeId` and `sha`; `request.opened` has `requestId`, `kind` and optional `changeId` and `shapingId`; `request.answered` has `requestId` and `optionId`; `verify.finished` has `runId`, `changeId`, optional `unitId` and `outcome` (`green`, `red` or `cannot-run`); `input.queued` has `inputId` and `sessionId`; `session.created` has `sessionId`, `role`, `model` and `effort`; `session.ended` has `sessionId` and `reason` (`closed`, `exited` or `failed`); `pull-request.checks-changed` has `changeId`, `number` and `state` (`pending`, `success` or `failure`); `doc.version-created` has `docId` and `version`; `project.settings-changed` has `version` (the new project settings version) and `changed` (the names of the changed project settings, such as `mode` or `planGate`)

#### Scenario: Handlers switch exhaustively
- **WHEN** a function switches over `DomainEvent["type"]` with an exhaustiveness check and one catalog type is not handled
- **THEN** the typecheck fails

### Requirement: EventBus delivery
`EventBus` SHALL expose `subscribe(type | "*", handler)`, returning a function that removes the subscription, and `publish(events)`, which delivers the events in array order to every matching handler in subscription order, awaiting each handler before the next. The fake `InMemoryEventBus` SHALL also record every published event in order. The `system` entry SHALL provide `createEventBus()`, an in-process bus with the same delivery and failure behaviour that does not retain published events, and it SHALL pass the `EventBus` contract suite.

#### Scenario: Delivery follows order
- **WHEN** handlers A and B subscribe to `change.started` in that order and two `change.started` events are published together
- **THEN** the calls are A(event 1), B(event 1), A(event 2), B(event 2)

#### Scenario: Type filter and wildcard
- **WHEN** one handler subscribes to `change.started`, another to `"*"`, and a `change.paused` event is published
- **THEN** only the wildcard handler receives it

#### Scenario: Unsubscribed handler receives nothing
- **WHEN** a handler's unsubscribe function is called before an event is published
- **THEN** the handler is not called

#### Scenario: System bus passes the contract suite
- **WHEN** `bun run test` runs
- **THEN** the `EventBus` contract suite runs against the bus returned by `createEventBus()` and passes

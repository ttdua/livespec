## MODIFIED Requirements

### Requirement: Transaction helper with event collection
The store SHALL provide a transaction helper that runs a unit of work in one database transaction. In the unit the caller can run queries, record domain events, record app events (`AppEvent` from `@livespec/contracts`) and enqueue effects. On completion the transaction SHALL commit and the helper SHALL return the unit's result, the recorded domain events in recording order, the recorded app events in recording order as a separate list, and the effects the unit newly added to the outbox. The app event channel MUST accept only app events, and the domain event channel of a unit typed with `DomainEvent` MUST NOT accept app events. When the unit throws, the transaction SHALL roll back, the error SHALL be rethrown, and the recorded domain and app events MUST NOT be exposed. The store SHALL let a caller attach projectors to a database handle; attaching again appends after those already attached. After the unit of work returns and before commit, the helper SHALL call every projector attached to its handle, in attach order, with the unit's transaction and all domain events the unit recorded in recording order. It SHALL skip the projectors when the unit recorded no domain event. Projectors MUST NOT receive app events. A projector that throws SHALL roll the transaction back like a throwing unit.

#### Scenario: Committed work returns events
- **WHEN** a unit of work inserts a row, records two events and returns a value
- **THEN** the row is stored and the helper returns that value and both events in recording order

#### Scenario: Committed work returns app events separately
- **WHEN** a unit of work records a domain event, then two app events, and commits
- **THEN** the helper returns the domain event in its events and both app events, in recording order, in its app events

#### Scenario: Committed work lists its new effects
- **WHEN** a unit of work enqueues one new effect and one effect whose idempotency key is already reserved, and commits
- **THEN** the helper's result lists only the newly added effect

#### Scenario: Rolled-back work discards writes and events
- **WHEN** a unit of work inserts a row, records an event and then throws
- **THEN** the helper rethrows the same error, the row is not stored, and nothing recorded in the unit (events or effects) is observable afterwards

#### Scenario: Rolled-back work publishes no app event
- **WHEN** a unit of work records an app event and then throws, inside a caller that publishes the helper's app events with `publishAfterCommit` after it returns
- **THEN** the helper rethrows the same error, no app event is observable afterwards, and a subscriber to that app event type receives nothing

#### Scenario: Committed app event reaches its subscriber
- **WHEN** a unit of work records an app event and commits, and the caller publishes the returned app events with `publishAfterCommit`
- **THEN** a subscriber to that app event type receives the event

#### Scenario: App events do not reach projectors
- **WHEN** a projector is attached and a unit records only an app event and commits
- **THEN** the projector is not called

#### Scenario: Channels cannot be mixed up
- **WHEN** a unit typed with `DomainEvent` passes an app event to its domain event channel, or passes a domain event to its app event channel
- **THEN** the typecheck fails

#### Scenario: Projectors run before commit
- **WHEN** a projector that inserts one row per event is attached to the database handle and a unit records two events and commits
- **THEN** the projector was called once with both events in recording order through the unit's transaction, and both of its rows are stored

#### Scenario: Failing projector rolls back the unit
- **WHEN** an attached projector throws while a unit that inserted a row commits
- **THEN** the helper rethrows the projector's error, and neither the unit's row nor any projector row is stored

#### Scenario: No events, no projector call
- **WHEN** a projector is attached and a unit records no event
- **THEN** the projector is not called

#### Scenario: Attaching twice appends
- **WHEN** projector A and then projector B are attached to one handle in two calls and a unit records an event
- **THEN** A is called before B

#### Scenario: Projectors are per handle
- **WHEN** a projector is attached to one database handle and a unit runs on another handle
- **THEN** the projector is not called

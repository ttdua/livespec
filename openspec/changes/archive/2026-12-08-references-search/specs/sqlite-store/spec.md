## MODIFIED Requirements

### Requirement: Transaction helper with event collection
The store SHALL provide a transaction helper that runs a unit of work in one database transaction, in which the caller can run queries, record domain events and enqueue effects. On completion the transaction SHALL commit and the helper SHALL return the unit's result, the recorded events in recording order, and the effects the unit newly added to the outbox. When the unit throws, the transaction SHALL roll back, the error rethrown and the recorded events MUST NOT be exposed. The store SHALL let a caller attach projectors to a database handle; attaching again appends after those already attached; after the unit of work returns and before commit, the helper SHALL call every projector attached to its handle, in attach order, with the unit's transaction and all events the unit recorded in recording order, and SHALL skip them when the unit recorded no event. A projector that throws SHALL roll the transaction back like a throwing unit.

#### Scenario: Committed work returns events
- **WHEN** a unit of work inserts a row, records two events and returns a value
- **THEN** the row is stored and the helper returns that value and both events in recording order

#### Scenario: Committed work lists its new effects
- **WHEN** a unit of work enqueues one new effect and one effect whose idempotency key is already reserved, and commits
- **THEN** the helper's result lists only the newly added effect

#### Scenario: Rolled-back work discards writes and events
- **WHEN** a unit of work inserts a row, records an event and then throws
- **THEN** the helper rethrows the same error, the row is not stored, and nothing recorded in the unit (events or effects) is observable afterwards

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

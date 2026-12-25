## ADDED Requirements

### Requirement: Closing a delta inside a caller's transaction
The package SHALL export operations that apply or discard a change's delta inside a unit of work of `@livespec/store` whose database includes the docs tables, with the same rules, refusals, versions and events as "Apply on merge" and a discard. They MUST read and write only through the given unit, MUST record their events on it for the caller to publish after commit, and MUST NOT publish or open a transaction. The service's own apply and discard SHALL run the same decisions.

#### Scenario: Applied delta rolls back with the caller
- **WHEN** a caller's unit applies a delta and then throws
- **THEN** no version exists, the delta and its locks are unchanged and no event is published

#### Scenario: Committed apply publishes through the caller
- **WHEN** a caller's unit applies a delta that creates two versions and held a lock, commits and publishes the unit's events
- **THEN** two `doc.version-created` events and one `doc.locks-changed` event are published

#### Scenario: Refusal writes nothing
- **WHEN** a caller's unit applies a delta with a conflict and commits
- **THEN** the result is `spec-conflict` and the delta is unchanged

#### Scenario: Discard inside a unit
- **WHEN** a caller's unit discards a delta that held a lock and commits
- **THEN** the delta is empty, the lock is released, and one `doc.delta-changed` and one `doc.locks-changed` event are recorded on the unit

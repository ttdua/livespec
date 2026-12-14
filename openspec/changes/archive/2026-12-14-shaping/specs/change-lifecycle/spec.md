## ADDED Requirements

### Requirement: Change writes inside a caller's transaction
The package SHALL export unit-scoped operations that take a unit of work of `@livespec/store` whose database includes the changes tables, so another aggregate on the same store can create or amend changes atomically with its own writes: `createInUnit(deps, unit, input, actor)` with the same input, validation, refusals, naming, idempotency key and timeline row as "Creating a change"; `appendContextInUnit(deps, unit, changeId, note, actor)` with the same rules as "Context package before Start"; and `stagesInUnit(deps, unit, projectId, ids)` returning each change's name and stage, or `missing` when it is not a change of that project. The board version of a project SHALL rise by exactly 1 per unit that appends a change timeline row of that project, however many in-unit operations ran in it, as "Board version" requires. They MUST write only through the given unit, MUST record their events on it (published by the caller after commit) and MUST NOT publish or open another transaction. `ChangesService.create` and `appendContext` SHALL run the same decisions in their own unit.

#### Scenario: Created change rolls back with the caller
- **WHEN** a caller's unit creates change `rate-limit` with `createInUnit` and then throws
- **THEN** no change named `rate-limit` exists, the board version is unchanged and no `change.created` event is published

#### Scenario: Committed change publishes through the caller
- **WHEN** a caller's unit creates change `rate-limit` with `createInUnit` and commits, and the caller publishes the unit's events
- **THEN** the change exists not started with one `created` row, and one `change.created` event is published

#### Scenario: Several writes in one unit bump the board once
- **WHEN** one caller unit creates two changes and appends a note to a third change of the same project, and commits
- **THEN** the project's board version rose by exactly 1

#### Scenario: Same rules as the service
- **WHEN** `createInUnit` is called with base `Add_Login`, and `appendContextInUnit` on a started change
- **THEN** the results are `invalid-change` with an issue at `name` and `change-started`, and nothing is written

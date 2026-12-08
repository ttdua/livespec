## MODIFIED Requirements

### Requirement: Contracts package
The repository SHALL contain the workspace package `@livespec/contracts` at `packages/contracts`, following the workspace package conventions, with five entry points: the root entry (kernel types, ports, event catalog), `@livespec/contracts/fakes` (in-memory fakes), `@livespec/contracts/testing` (contract suites), `@livespec/contracts/system` (standard-library `Clock` and `IdGenerator`, and the no-op `Logger` and `Tracer` used as production defaults) and `@livespec/contracts/app` (application helpers built on the ports).

#### Scenario: Entry points resolve
- **WHEN** a test file in another workspace imports from `@livespec/contracts`, `@livespec/contracts/fakes`, `@livespec/contracts/testing`, `@livespec/contracts/system` and `@livespec/contracts/app` and the repository is type-checked and tested
- **THEN** each import resolves and `bun run check` passes

### Requirement: No runtime dependency
`@livespec/contracts` MUST NOT declare any `dependencies`; it SHALL use only the Bun runtime and its standard library. Only modules under `testing/` and test files (`*.test.ts`) MAY import `bun:test`; no module reachable from the root, `fakes`, `system` or `app` entry MUST import it.

#### Scenario: No dependencies declared
- **WHEN** `packages/contracts/package.json` is read
- **THEN** it declares no `dependencies` entries

#### Scenario: Test runner stays out of production entries
- **WHEN** the modules reachable from the root, `fakes`, `system` and `app` entries are scanned
- **THEN** none imports `bun:test`

## ADDED Requirements

### Requirement: Application helpers entry
The `@livespec/contracts/app` entry SHALL export exactly `traced` and `publishAfterCommit`, and the root entry MUST NOT export either.

#### Scenario: Helpers stay off the root entry
- **WHEN** the root entry `@livespec/contracts` is imported
- **THEN** it exports neither `traced` nor `publishAfterCommit`

### Requirement: Traced application operations
`traced(tracer, name, attributes, fn)` SHALL run `fn` inside a span named `name` opened with `attributes` and return the `Result` that `fn` resolves to. When that result is refused, it SHALL set the span attribute `error.code` to the error's code; a successful result MUST NOT set `error.code`.

#### Scenario: Refusal is recorded on the span
- **WHEN** `traced` runs a function that resolves to a refused `Result` with code `not-found`
- **THEN** it returns that result and the span carries `error.code` = `not-found`

#### Scenario: Success sets no error code
- **WHEN** `traced` runs a function that resolves to a successful `Result`
- **THEN** it returns that result and the span has no `error.code` attribute

#### Scenario: Thrown errors pass through
- **WHEN** `traced` runs a function that rejects with an error
- **THEN** `traced` rejects with the same error and the span has no `error.code` attribute

### Requirement: Publish after commit
`publishAfterCommit(bus, events, logger)` SHALL publish `events` on `bus` and MUST NOT throw. A rejected publish SHALL be logged once as the warning `event publish failed` with the event ids and the error; each handler failure in the publish report SHALL be logged as the warning `event handler failed` with its event id and error. An empty event list MUST NOT be published.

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

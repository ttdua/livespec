## ADDED Requirements

### Requirement: Logger port
`Logger` SHALL expose `debug`, `info`, `warn` and `error`, each taking a message and optional fields, and `child(fields)`, which returns a logger that adds those fields to every entry. Logging MUST NOT throw to the caller, whatever the fields hold. The `fakes` entry SHALL provide `noopLogger`, which discards every entry, and the `system` entry SHALL re-export it.

#### Scenario: Logging never throws
- **WHEN** a logger logs at every level with fields holding an `Error`, `undefined` and an object that refers to itself
- **THEN** every call returns normally

#### Scenario: Child logger never throws
- **WHEN** `child({ module: "x" })` is called on a logger and the child logs at every level
- **THEN** every call returns normally

### Requirement: Tracer port
`Tracer` SHALL expose `span(name, fn, attributes?)`, which runs `fn` with a `Span` and returns `fn`'s result, ending the span when `fn` returns or its promise settles; an error thrown or rejected by `fn` MUST reach the caller unchanged. `Span` SHALL expose `setAttribute(key, value)` and `recordError(error)`. The `fakes` entry SHALL provide `noopTracer`, which runs `fn` without recording anything, and the `system` entry SHALL re-export it.

#### Scenario: Span returns sync and async results
- **WHEN** `span("a", () => 1)` and `span("b", async () => 2)` are called
- **THEN** the first returns 1 and the second resolves to 2

#### Scenario: Errors pass through
- **WHEN** `fn` throws `E` synchronously, or returns a promise that rejects with `E`
- **THEN** `span` throws `E`, or returns a promise that rejects with `E`

## MODIFIED Requirements

### Requirement: Contracts package
The repository SHALL contain the workspace package `@livespec/contracts` at `packages/contracts`, following the workspace package conventions, with four entry points: the root entry (kernel types, ports, event catalog), `@livespec/contracts/fakes` (in-memory fakes), `@livespec/contracts/testing` (contract suites) and `@livespec/contracts/system` (standard-library `Clock` and `IdGenerator`, and the no-op `Logger` and `Tracer` used as production defaults).

#### Scenario: Entry points resolve
- **WHEN** a test file in another workspace imports from `@livespec/contracts`, `@livespec/contracts/fakes`, `@livespec/contracts/testing` and `@livespec/contracts/system` and the repository is type-checked and tested
- **THEN** each import resolves and `bun run check` passes

### Requirement: Port contract suites
For every port the `testing` entry SHALL export `describe<Port>Contract(label, setup)`, which registers `bun:test` cases for the port's behaviour; `setup` returns a fresh subject for each test: the port plus the fixtures a real adapter must also supply. Every fake SHALL pass its port's suite in `bun run test`, and a suite MUST test only behaviour a real adapter can also reproduce.

#### Scenario: Every port has a suite run against its fake
- **WHEN** `bun run test` runs
- **THEN** the contract suites of `ForgePort`, `GitPort`, `VerifyPort`, `DeciderPort`, `AgentSessionPort`, `UsagePort`, `Clock`, `IdGenerator`, `EventBus`, `Logger` and `Tracer` each run against the matching fake and pass

#### Scenario: Subjects carry adapter fixtures
- **WHEN** the subject types of the suites are read
- **THEN** they require a seeded forge repository with a head branch, a git remote with credentials, commands with known exit codes and durations, a scripted decider backend, and a way to finish a running agent turn

#### Scenario: A broken fake fails its suite
- **WHEN** a fake is changed so that one contract behaviour no longer holds and `bun run test` runs
- **THEN** the suite reports a failing test named after that behaviour

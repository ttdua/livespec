## ADDED Requirements

### Requirement: Timers port
`Timers` SHALL expose `setTimeout(fn, ms)`, which arms a timer and returns an opaque `TimerHandle`, and `clearTimeout(handle)`, which disarms it. An armed timer MUST run its function at most once, and a cleared timer MUST NOT run it; clearing `undefined` or a handle whose timer already ran or was cleared MUST do nothing. The `system` entry SHALL provide `systemTimers`, backed by the runtime's timers.

#### Scenario: A timer runs once
- **WHEN** a timer is armed and comes due
- **THEN** its function runs exactly once

#### Scenario: A cleared timer never runs
- **WHEN** a timer is armed and then cleared before it comes due
- **THEN** its function never runs

#### Scenario: Clearing nothing is harmless
- **WHEN** `clearTimeout` is called with `undefined`, and with the handle of a timer that already ran
- **THEN** neither call throws, and no other armed timer is affected

### Requirement: Manual timers fake
The `fakes` entry SHALL provide `ManualTimers`, a `Timers` that MUST run no timer until told. It SHALL report how many armed timers are pending, and on request run every pending timer in the order they were armed and return how many ran.

#### Scenario: Manual timers run only when told
- **WHEN** a `ManualTimers` arms timers `a` and `b` with 10_000 ms and 5 ms, clears none, and is asked to run its pending timers
- **THEN** it reports 2 pending before the request, runs `a` then `b`, returns 2, and reports 0 pending after

## MODIFIED Requirements

### Requirement: Contracts package
The repository SHALL contain the workspace package `@livespec/contracts` at `packages/contracts`, following the workspace package conventions, with five entry points: the root entry (kernel types, ports, event catalog), `@livespec/contracts/fakes` (in-memory fakes), `@livespec/contracts/testing` (contract suites), `@livespec/contracts/system` (standard-library `Clock`, `Timers` and `IdGenerator`, and the no-op `Logger` and `Tracer` used as production defaults) and `@livespec/contracts/app` (application helpers built on the ports).

#### Scenario: Entry points resolve
- **WHEN** a test file in another workspace imports from `@livespec/contracts`, `@livespec/contracts/fakes`, `@livespec/contracts/testing`, `@livespec/contracts/system` and `@livespec/contracts/app` and the repository is type-checked and tested
- **THEN** each import resolves and `bun run check` passes

### Requirement: Port contract suites
For every port the `testing` entry SHALL export `describe<Port>Contract(label, setup)`, which registers `bun:test` cases for the port's behaviour; `setup` returns a fresh subject for each test: the port plus the fixtures a real adapter must also supply. Every fake SHALL pass its port's suite in `bun run test`, and a suite MUST test only behaviour a real adapter can also reproduce.

#### Scenario: Every port has a suite run against its fake
- **WHEN** `bun run test` runs
- **THEN** the contract suites of `ForgePort`, `GitPort`, `VerifyPort`, `DeciderPort`, `AgentSessionPort`, `UsagePort`, `Clock`, `Timers`, `IdGenerator`, `EventBus`, `Logger` and `Tracer` each run against the matching fake and pass

#### Scenario: Subjects carry adapter fixtures
- **WHEN** the subject types of the suites are read
- **THEN** they require a seeded forge repository with a head branch, a git remote with credentials, commands with known exit codes and durations, a scripted decider backend, a way to finish a running agent turn, and a way to bring an armed timer due

#### Scenario: A broken fake fails its suite
- **WHEN** a fake is changed so that one contract behaviour no longer holds and `bun run test` runs
- **THEN** the suite reports a failing test named after that behaviour

#### Scenario: Timers suite runs against the system adapter
- **WHEN** `bun run test` runs
- **THEN** the `Timers` contract suite also runs against `systemTimers` and passes

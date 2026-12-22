## MODIFIED Requirements

### Requirement: Contracts package
The repository SHALL contain the workspace package `@livespec/contracts` at `packages/contracts`, following the workspace package conventions, with five entry points: the root entry (kernel types, ports, event catalog), `@livespec/contracts/fakes` (in-memory fakes), `@livespec/contracts/testing` (contract suites), `@livespec/contracts/system` (standard-library `Clock`, `Timers` and `IdGenerator`, and the no-op `Logger` and `Tracer` used as production defaults) and `@livespec/contracts/app` (application helpers built on the ports).

#### Scenario: Entry points resolve
- **WHEN** a test file in another workspace imports from `@livespec/contracts`, `@livespec/contracts/fakes`, `@livespec/contracts/testing`, `@livespec/contracts/system` and `@livespec/contracts/app` and the repository is type-checked and tested
- **THEN** each import resolves and `task check` passes

### Requirement: Infrastructure-free contracts
Modules of `@livespec/contracts` outside `system/`, `testing/` and test files (`*.test.ts`) SHALL import only other modules of the package. Non-test modules outside `system/` MUST NOT read the clock, generate random values or ids, or call Bun runtime APIs; time and ids reach them only through `Clock` and `IdGenerator`.

#### Scenario: Foreign import is rejected
- **WHEN** a module under `packages/contracts/src/ports` imports a package or a Node or Bun built-in and `task test:unit` runs
- **THEN** the repository guard test fails and names the file

#### Scenario: Ambient time or randomness is rejected
- **WHEN** a non-test module outside `system/` calls `Date.now()`, `new Date()` without arguments, `Math.random()`, `crypto.randomUUID()` or a `Bun.` API and `task test:unit` runs
- **THEN** the repository guard test fails and names the file

### Requirement: Port contract suites
For every port the `testing` entry SHALL export `describe<Port>Contract(label, setup)`, which registers `bun:test` cases for the port's behaviour; `setup` returns a fresh subject for each test: the port plus the fixtures a real adapter must also supply. Every fake SHALL pass its port's suite in `task test:unit`, and a suite MUST test only behaviour a real adapter can also reproduce.

#### Scenario: Every port has a suite run against its fake
- **WHEN** `task test:unit` runs
- **THEN** the contract suites of `ForgePort`, `GitPort`, `VerifyPort`, `DeciderPort`, `AgentSessionPort`, `UsagePort`, `Clock`, `Timers`, `IdGenerator`, `EventBus`, `Logger` and `Tracer` each run against the matching fake and pass

#### Scenario: Subjects carry adapter fixtures
- **WHEN** the subject types of the suites are read
- **THEN** they require a seeded forge repository with a head branch, a git remote with credentials, commands with known exit codes and durations, a scripted decider backend, a way to finish a running agent turn, and a way to bring an armed timer due

#### Scenario: A broken fake fails its suite
- **WHEN** a fake is changed so that one contract behaviour no longer holds and `task test:unit` runs
- **THEN** the suite reports a failing test named after that behaviour

#### Scenario: Timers suite runs against the system adapter
- **WHEN** `task test:unit` runs
- **THEN** the `Timers` contract suite also runs against `systemTimers` and passes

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
- **WHEN** `task test:unit` runs
- **THEN** the `EventBus` contract suite, including its app event cases, runs against the bus returned by `createEventBus()` and against `InMemoryEventBus`, and passes

## MODIFIED Requirements

### Requirement: Composition root
The web application SHALL build its app container from an `AppConfig` and the user's home directory in one composition root under `apps/web/src/lib/server/composition/`; the callers take the home directory from `@livespec/config`'s process input. It SHALL open the store at `storage.databasePath` with `storage.busyTimeoutMs`, migrate it with the store's and the `projects` module migrations, ensure the app settings with that home directory, and bind the store, the system `Clock`, `IdGenerator` and `EventBus`, the local file `Logger`, the no-op `Tracer`, and the project and app settings services. The store MUST be created first, so that it is disposed last. Tests SHALL run the same wiring with fakes.

#### Scenario: Container from AppConfig
- **WHEN** the composition root builds the container from an `AppConfig` whose data directory is a new temporary directory
- **THEN** `<data dir>/livespec.db` exists with the outbox and projects migrations applied, and the store, `Clock`, `IdGenerator`, `EventBus`, `Logger`, `Tracer`, project service and app settings service tokens resolve

#### Scenario: App settings default from the home directory
- **WHEN** the container is built for the first time on a new data directory with home `/home/u`
- **THEN** the app settings service returns version 1 with `projectsRoot` `/home/u/ls_projects`

#### Scenario: Settings reach the adapters
- **WHEN** the container is built from an `AppConfig` with `storage.busyTimeoutMs` 7000 and `log.level` `warn`
- **THEN** the store connection reports a `busy_timeout` of 7000, and an `info` entry logged through the resolved `Logger` is not written while a `warn` entry is

#### Scenario: Store is closed last
- **WHEN** the built container is disposed
- **THEN** the store is closed after every other disposable app instance and further queries through it fail

#### Scenario: Container from fakes
- **WHEN** a test wires the container with a test store, `ManualClock`, `SequentialIdGenerator`, `InMemoryEventBus`, the no-op logger and the no-op tracer
- **THEN** resolving `Clock` returns the `ManualClock`, resolving `IdGenerator` yields `change-1` for the first change id, and adding a project through the resolved project service records a `project.added` event on the `InMemoryEventBus`

## MODIFIED Requirements

### Requirement: Composition root
The web application SHALL build its app container from an `AppConfig` in one composition root under `apps/web/src/lib/server/composition/`. It SHALL open the store at `storage.databasePath` with `storage.busyTimeoutMs`, migrate it with the store's own migrations, the `forge` migrations and the `docs` migrations, and bind the store, the system `Clock` and `IdGenerator`, the local file `Logger`, the no-op `Tracer`, the forge account services (account directory, connections, token source and scope check) built from the real `gh`, tea config, GitHub and Gitea adapters with `forge.teaConfigPaths`, and the durable docs service built from the SQLite docs repository with `specConcurrency` fixed to `lock`. The store MUST be created first, so that it is disposed last. Tests SHALL run the same wiring with fakes.

#### Scenario: Container from AppConfig
- **WHEN** the composition root builds the container from an `AppConfig` whose data directory is a new temporary directory
- **THEN** `<data dir>/livespec.db` exists with the outbox, `forge` and `docs` migrations applied, and the store, `Clock`, `IdGenerator`, `Logger`, `Tracer`, the four forge service tokens and the durable docs token resolve

#### Scenario: Settings reach the adapters
- **WHEN** the container is built from an `AppConfig` with `storage.busyTimeoutMs` 7000 and `log.level` `warn`
- **THEN** the store connection reports a `busy_timeout` of 7000, and an `info` entry logged through the resolved `Logger` is not written while a `warn` entry is

#### Scenario: Store is closed last
- **WHEN** the built container is disposed
- **THEN** the store is closed after every other disposable app instance and further queries through it fail

#### Scenario: Container from fakes
- **WHEN** a test wires the container with a test store, `ManualClock`, `SequentialIdGenerator`, the no-op logger, the no-op tracer and the forge fakes
- **THEN** resolving `Clock` returns the `ManualClock` and resolving `IdGenerator` yields `change-1` for the first change id

#### Scenario: Tea config path reaches the forge services
- **WHEN** the container is built from an `AppConfig` whose `forge.teaConfigPaths` names a temporary tea config with login `work`
- **THEN** listing accounts through the resolved account directory includes `work`

#### Scenario: Durable docs service uses the app store
- **WHEN** through the resolved durable docs service of a container built from an `AppConfig`, change A adds the product doc, change B then adds the product doc, and A's delta is applied on merge
- **THEN** B's write is refused with `spec-locked` (the default `lock` mode) and version 1 of the product is stored in `<data dir>/livespec.db`

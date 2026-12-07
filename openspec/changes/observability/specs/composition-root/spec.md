## MODIFIED Requirements

### Requirement: Composition root
The web application SHALL build its app container from an `AppConfig` in one composition root under `apps/web/src/lib/server/composition/`. It SHALL open and migrate the store at `storage.databasePath` with `storage.busyTimeoutMs`, and bind the store, the system `Clock` and `IdGenerator`, a `Logger`, a `Tracer`, the web telemetry and the trace propagator. When `telemetry.dsn` is not set it MUST bind the local file `Logger`, the no-op `Tracer` and the no-op web telemetry and propagator. When `telemetry.dsn` is set it MUST bind the Sentry `Tracer`, a `Logger` that writes the local file and forwards to Sentry, and the Sentry web telemetry and propagator, as the observability capability defines. The store MUST be created first, so that it is disposed last, and the telemetry client MUST be disposed after every other adapter except the store. Tests SHALL run the same wiring with fakes.

#### Scenario: Container from AppConfig
- **WHEN** the composition root builds the container from an `AppConfig` whose data directory is a new temporary directory
- **THEN** `<data dir>/livespec.db` exists with the outbox migration applied, and the store, `Clock`, `IdGenerator`, `Logger` and `Tracer` tokens resolve

#### Scenario: Settings reach the adapters
- **WHEN** the container is built from an `AppConfig` with `storage.busyTimeoutMs` 7000 and `log.level` `warn`
- **THEN** the store connection reports a `busy_timeout` of 7000, and an `info` entry logged through the resolved `Logger` is not written while a `warn` entry is

#### Scenario: Store is closed last
- **WHEN** the built container is disposed
- **THEN** the store is closed after every other disposable app instance and further queries through it fail

#### Scenario: Container from fakes
- **WHEN** a test wires the container with a test store, `ManualClock`, `SequentialIdGenerator`, the no-op logger and the no-op tracer
- **THEN** resolving `Clock` returns the `ManualClock` and resolving `IdGenerator` yields `change-1` for the first change id

#### Scenario: No DSN binds the no-op tracer
- **WHEN** the container is built from an `AppConfig` without `telemetry.dsn`
- **THEN** resolving `Tracer` returns the no-op tracer and no Sentry SDK module was evaluated

#### Scenario: DSN binds the Sentry adapters
- **WHEN** the container is built from an `AppConfig` with `telemetry.dsn` set and a recording SDK fake in place of the Sentry SDK
- **THEN** resolving `Tracer` returns the Sentry tracer, and disposing the container flushes the telemetry client before the store is closed

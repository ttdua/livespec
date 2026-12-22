## MODIFIED Requirements

### Requirement: Usage package
The repository SHALL contain the workspace package `@livespec/usage` at `packages/usage`, following the workspace package conventions, with the entries `.` (domain, store and services) and `./testing` (fakes). Modules under `src/domain/` MUST import only `@livespec/contracts` and relative modules, and MUST NOT call `Date.now()`, `new Date()` without arguments, `Math.random()`, `crypto.randomUUID()`, `Bun.*` or `process.*`.

#### Scenario: Entries resolve
- **WHEN** a test in another workspace imports `UsageReports` from `@livespec/usage` and `StaticPriceCatalog` from `@livespec/usage/testing`, and `task check` runs
- **THEN** both imports resolve and the check passes

#### Scenario: Impure domain code is refused
- **WHEN** a module under `packages/usage/src/domain/` calls `Date.now()`, uses `process.env` or imports `kysely` or a `node:` module
- **THEN** the repository guard test fails naming that module

### Requirement: SQLite usage records
The package SHALL provide a `UsagePort` adapter that stores usage records in the app's SQLite store under the migration module `usage`, and it SHALL pass `describeUsageContract`. Token counts and the duration MUST be non-negative integers; the adapter SHALL throw on a record that breaks this and store nothing, because producers are application code, not user input.

#### Scenario: Adapter passes the port contract
- **WHEN** `task test:unit` runs the usage contract suite against the SQLite adapter on a test store
- **THEN** every case passes

#### Scenario: Records survive a restart
- **WHEN** a record is stored, the store is closed and reopened on the same file
- **THEN** listing returns the record with equal fields

#### Scenario: Negative token count is rejected
- **WHEN** a record with `output: -1` is recorded
- **THEN** the call throws and listing returns nothing

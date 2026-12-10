## MODIFIED Requirements

### Requirement: Usage records
`UsagePort` SHALL store per-step usage records (id, instant, project, optional Shaping, change, unit and session, role or `decider`, optional phase kind, agent, model id, tier and effort, `TokenUsage`, duration, optional decider entry) and list them by project, change, any of several changes (`changeIds`), session and time range (start inclusive, end exclusive) in ascending time order. All given filters SHALL combine with AND; an empty `changeIds` list MUST match no record.

#### Scenario: Records list in time order
- **WHEN** three records of one change are recorded out of time order and listed by that change
- **THEN** they are returned in ascending time order and records of other changes are absent

#### Scenario: Records filter by project
- **WHEN** records of two projects are listed by one project
- **THEN** only that project's records are returned

#### Scenario: Records filter by session and time range
- **WHEN** records of two sessions at day 1, 2 and 3 are listed by one session from day 2 inclusive to day 3 exclusive
- **THEN** only that session's record at day 2 is returned

#### Scenario: Records filter by many changes
- **WHEN** records of three changes are listed with `changeIds` naming two of them
- **THEN** the records of those two changes are returned in ascending time order and the third change's records are absent

#### Scenario: Many changes combine with other filters
- **WHEN** records of two changes in two projects are listed with `changeIds` naming both changes and one project
- **THEN** only the records of that project are returned

#### Scenario: Empty change list matches nothing
- **WHEN** records exist and `changeIds` is an empty list
- **THEN** no record is returned

### Requirement: App event catalog
The root entry SHALL define every app event (app-level data, no project) as `{ id, type, occurredAt, payload }` discriminated by `type`, without `projectId`, export `AppEvent` as the union of a closed catalog separate from the domain event catalog and `APP_EVENT_TYPES` listing its types, and give each type the payload below. App and domain event type names MUST be disjoint. A change that needs another app event MUST add it to this catalog and this requirement.

#### Scenario: App payloads
- **WHEN** the app payload types are read
- **THEN** `app.settings-changed` has `version` (the new app settings version) and `changed` (the names of the changed app settings); `pools.changed` has `scope` (`orchestrator` or `worker`) and optional `agentId` and `modelId` (the pool entry concerned); `forge.connection-changed` has `connectionKey` (the opaque forge connection key); `usage.settings-changed` has `changed` (the names of the changed usage settings: `priceOverride`, `modelAlias` or `retentionDays`)

#### Scenario: App events carry no project
- **WHEN** an `app.settings-changed` sample is built with `id`, `type`, `occurredAt` and `payload`, and code reads `projectId` from an `AppEvent`
- **THEN** the sample type-checks as an `AppEvent`, and reading `projectId` fails the typecheck

#### Scenario: Project and app events are not interchangeable
- **WHEN** an `AppEvent` is passed where a `DomainEvent` is expected, or a `DomainEvent` where an `AppEvent` is expected
- **THEN** the typecheck fails

#### Scenario: App catalog is closed and complete
- **WHEN** `APP_EVENT_TYPES` is read
- **THEN** it lists exactly `app.settings-changed`, `pools.changed`, `forge.connection-changed` and `usage.settings-changed`, with no duplicates and none of them in `EVENT_TYPES`

#### Scenario: App handlers switch exhaustively
- **WHEN** a function switches over `AppEvent["type"]` with an exhaustiveness check and one app event type is not handled
- **THEN** the typecheck fails

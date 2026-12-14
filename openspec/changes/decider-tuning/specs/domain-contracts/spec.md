## MODIFIED Requirements

### Requirement: App event catalog
The root entry SHALL define every app event (app-level data, no project) as `{ id, type, occurredAt, payload }` discriminated by `type`, without `projectId`, export `AppEvent` as the union of a closed catalog separate from the domain event catalog and `APP_EVENT_TYPES` listing its types, and give each type the payload below. App and domain event type names MUST be disjoint. A change that needs another app event MUST add it to this catalog and this requirement.

#### Scenario: App payloads
- **WHEN** the app payload types are read
- **THEN** `app.settings-changed` has `version` (the new app settings version) and `changed` (the names of the changed app settings); `pools.changed` has `scope` (`orchestrator` or `worker`) and optional `agentId` and `modelId` (the pool entry concerned); `forge.connection-changed` has `connectionKey` (the opaque forge connection key); `usage.settings-changed` has `changed` (the names of the changed usage settings: `priceOverride`, `modelAlias` or `retentionDays`); `decider.tuned` has `parameter` (`effort-cuts`, `tier-cuts` or `lower-margin`), `mode` (`budget`, `standard` or `premium`), `cause` (`tune`, `revert`, `undo`, `user` or `drift`) and `line` (the display line of the change)

#### Scenario: App events carry no project
- **WHEN** an `app.settings-changed` sample is built with `id`, `type`, `occurredAt` and `payload`, and code reads `projectId` from an `AppEvent`
- **THEN** the sample type-checks as an `AppEvent`, and reading `projectId` fails the typecheck

#### Scenario: Project and app events are not interchangeable
- **WHEN** an `AppEvent` is passed where a `DomainEvent` is expected, or a `DomainEvent` where an `AppEvent` is expected
- **THEN** the typecheck fails

#### Scenario: App catalog is closed and complete
- **WHEN** `APP_EVENT_TYPES` is read
- **THEN** it lists exactly `app.settings-changed`, `pools.changed`, `forge.connection-changed`, `usage.settings-changed` and `decider.tuned`, with no duplicates and none of them in `EVENT_TYPES`

#### Scenario: App handlers switch exhaustively
- **WHEN** a function switches over `AppEvent["type"]` with an exhaustiveness check and one app event type is not handled
- **THEN** the typecheck fails

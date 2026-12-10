## MODIFIED Requirements

### Requirement: Changing app settings
Changing app settings SHALL take the expected current version and a partial set of settings, and follow the rules of changing project settings: whole validation, no-op on equal values, and the next version with a history entry. When a value changes, it SHALL, after commit, publish one `app.settings-changed` event with the new version and the dotted paths of the changed settings. A refused change and a change that alters no value MUST publish nothing.

#### Scenario: Relative projects root is refused
- **WHEN** app settings are changed with `projectsRoot` `projects`
- **THEN** the change is refused with an issue at path `settings.projectsRoot`

#### Scenario: Shaping limit above the total is refused
- **WHEN** app settings are changed with `shapingSessions` 9 while `totalSessions` is 8
- **THEN** the change is refused with an issue at path `settings.limits.shapingSessions`

#### Scenario: Limit change stores a new version
- **WHEN** app settings at version 1 are changed with `totalSessions` 12 and expected version 1
- **THEN** app settings are version 2 with `totalSessions` 12 and the history entry for version 2 names `limits.totalSessions` as changed

#### Scenario: Stored change publishes one event
- **WHEN** app settings at version 1 are changed with `totalSessions` 12 and expected version 1
- **THEN** one `app.settings-changed` event is published with version 2 and changed `["limits.totalSessions"]`

#### Scenario: Refused change publishes nothing
- **WHEN** app settings are changed with `projectsRoot` `projects`, or with a stale expected version
- **THEN** no event is published

#### Scenario: Unchanged values publish nothing
- **WHEN** app settings are changed with values equal to the current ones
- **THEN** the call succeeds, the version is unchanged and no event is published

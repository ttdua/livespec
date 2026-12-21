## MODIFIED Requirements

### Requirement: App settings defaults
App settings SHALL consist of `projectsRoot` (an absolute path), `limits` with `totalSessions` and `shapingSessions`, integers of at least 1, `shapingSessions` at most `totalSessions`, `reviewerIndependence`, a boolean that turns on the rule "reviewer avoids the implementer's model" of the decider rules, and `outboxRetentionDays`, the number of days a `done` effect keeps its payload, one of 1, 7 or 30. Defaults MUST be `projectsRoot` `<home>/ls_projects` (`<home>` an absolute path given by the caller; a relative one is refused), `totalSessions` 8, `shapingSessions` 2, `reviewerIndependence` `false` and `outboxRetentionDays` 30. Ensuring app settings SHALL store the defaults as version 1 only when none are stored. A stored app settings value without `reviewerIndependence` SHALL read as `reviewerIndependence` `false`, and one without `outboxRetentionDays` SHALL read as `outboxRetentionDays` 30; a stored non-boolean independence or a stored retention other than 1, 7 or 30 MUST make the read throw, as for any other invalid stored setting.

#### Scenario: Defaults on first start
- **WHEN** app settings are ensured with home `/home/u` on an empty database
- **THEN** the app settings are version 1 with `projectsRoot` `/home/u/ls_projects`, `totalSessions` 8, `shapingSessions` 2, `reviewerIndependence` `false` and `outboxRetentionDays` 30

#### Scenario: Stored settings survive a restart
- **WHEN** the projects root is changed to `/data/projects` and app settings are then ensured again with home `/home/u`
- **THEN** `projectsRoot` is still `/data/projects`

#### Scenario: Changed independence survives ensuring again
- **WHEN** `reviewerIndependence` is changed to `true` and app settings are then ensured again with home `/home/u`
- **THEN** `reviewerIndependence` is still `true`

#### Scenario: Stored settings from before the independence setting
- **WHEN** the stored app settings value holds `projectsRoot` and `limits` but no `reviewerIndependence` and no `outboxRetentionDays`
- **THEN** reading the app settings returns `reviewerIndependence` `false`, `outboxRetentionDays` 30 and the other values unchanged

#### Scenario: Stored non-boolean independence fails the read
- **WHEN** the stored app settings value holds `reviewerIndependence` `"yes"`
- **THEN** reading the app settings throws an error starting with `corrupt app settings` that names `settings.reviewerIndependence`

#### Scenario: Stored settings from before the retention setting
- **WHEN** the stored app settings value holds `projectsRoot`, `limits` and `reviewerIndependence` `true` but no `outboxRetentionDays`
- **THEN** reading the app settings returns `reviewerIndependence` `true`, `outboxRetentionDays` 30 and the other values unchanged

#### Scenario: Stored retention outside the choices fails the read
- **WHEN** the stored app settings value holds `outboxRetentionDays` 14
- **THEN** reading the app settings throws an error starting with `corrupt app settings` that names `settings.outboxRetentionDays`

#### Scenario: Relative home is refused
- **WHEN** app settings are ensured with home `home/u` on an empty database
- **THEN** ensuring fails with an error naming `home` and no app settings are stored

### Requirement: Changing app settings
Changing app settings SHALL take the expected current version and a partial set of settings, and follow the rules of changing project settings: whole validation, no-op on equal values, and the next version with a history entry. When a value changes, it SHALL, after commit, publish one `app.settings-changed` event with the new version and the dotted paths of the changed settings. A refused change and a change that alters no value MUST publish nothing.

#### Scenario: Relative projects root is refused
- **WHEN** app settings are changed with `projectsRoot` `projects`
- **THEN** the change is refused with an issue at path `settings.projectsRoot`

#### Scenario: Shaping limit above the total is refused
- **WHEN** app settings are changed with `shapingSessions` 9 while `totalSessions` is 8
- **THEN** the change is refused with an issue at path `settings.limits.shapingSessions`

#### Scenario: Non-boolean independence is refused
- **WHEN** app settings are changed with `reviewerIndependence` `"yes"`
- **THEN** the change is refused with an issue at path `settings.reviewerIndependence`

#### Scenario: Retention outside the choices is refused
- **WHEN** app settings are changed with `outboxRetentionDays` 14
- **THEN** the change is refused with an issue at path `settings.outboxRetentionDays` and the stored settings are unchanged

#### Scenario: Retention change is versioned and announced
- **WHEN** app settings at version 1 are changed with `outboxRetentionDays` 7 and expected version 1
- **THEN** app settings are version 2 with `outboxRetentionDays` 7, and one `app.settings-changed` event is published with version 2 and changed `["outboxRetentionDays"]`

#### Scenario: Independence change is versioned and announced
- **WHEN** app settings at version 1 are changed with `reviewerIndependence` `true` and expected version 1
- **THEN** app settings are version 2 with `reviewerIndependence` `true`, the history entry for version 2 names `reviewerIndependence` as changed, and one `app.settings-changed` event is published with version 2 and changed `["reviewerIndependence"]`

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

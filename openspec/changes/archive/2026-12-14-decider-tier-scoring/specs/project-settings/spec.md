## MODIFIED Requirements

### Requirement: Project settings defaults
Project settings SHALL consist of `connection`, `orchestratorModel` (a `ModelRef`), `mode` (`budget`, `standard` or `premium`), `frontier` (boolean), `allowTierDown` (boolean: whether a session decision whose tier has no candidate may use the nearest lower tier), `planGate` (`always` or `on-escalation`), `dependencyBlock` (`start` or `build`), `specConcurrency` (`lock` or `detect`) and `workflowPack`. Connection and orchestrator model have no default; `allowTierDown` MUST default to `false`, and the other settings MUST default to the workflow settings table.

#### Scenario: Defaults match the workflow settings table
- **WHEN** the settings of a newly added project are read
- **THEN** mode is `standard`, frontier is `false`, `allowTierDown` is `false`, `planGate` is `always`, `dependencyBlock` is `start`, `specConcurrency` is `lock` and `workflowPack` is `agent-skills`

#### Scenario: Tier down can be turned on
- **WHEN** the settings of a project are changed with `allowTierDown` `true`
- **THEN** the stored settings hold `allowTierDown` `true`, and the `project.settings-changed` event names `allowTierDown`

#### Scenario: Non-boolean tier down is refused
- **WHEN** project settings are changed with `allowTierDown` `"yes"`
- **THEN** the change is refused with `invalid-settings` and an issue at path `settings.allowTierDown`

### Requirement: Persistence and fakes
Projects and settings SHALL be stored in the shared SQLite database through the module migration set `projects`. A stored settings value that no longer passes validation MUST make the read throw an error whose message contains the project id (or `app settings`), instead of returning the value; corrupt storage is a defect, not a domain outcome. A stored project settings value without `allowTierDown`, written before the setting existed, SHALL read with `allowTierDown` `false`. The `fakes` entry SHALL provide in-memory repositories, and they and the SQLite repositories SHALL pass the same repository contract tests.

#### Scenario: Settings round-trip through SQLite
- **WHEN** a project is added and every project setting is changed to a non-default value on a test store, and the project is read back through a new repository instance
- **THEN** the read settings equal the written ones

#### Scenario: Corrupt stored settings fail the read
- **WHEN** the stored settings JSON of a project is overwritten with `{"mode":"turbo"}` and the project is read
- **THEN** the read throws an error whose message contains the project id

#### Scenario: Settings stored before the setting existed
- **WHEN** the stored settings JSON of a project holds every other setting and no `allowTierDown`, and the project is read
- **THEN** the read succeeds with `allowTierDown` `false`

#### Scenario: Fake and SQLite repositories behave alike
- **WHEN** the repository contract tests run against the in-memory and the SQLite repositories
- **THEN** both pass

## ADDED Requirements

### Requirement: Writable folders setting
`writableFolders` SHALL be a list of at most 50 distinct paths relative to the worktree, with `/` between segments. An entry MUST be refused with an issue at `settings.writableFolders.<index>` when it is empty or absolute, holds a control character or a backslash, has an empty, `.`, `..` or `.git` segment (`.git` in any letter case), or repeats an earlier one. Stored settings without the field SHALL read as an empty list.

#### Scenario: Folders are saved
- **WHEN** the settings of a project are changed with `writableFolders` `["node_modules/.cache", "apps/web/gen"]`
- **THEN** the stored settings hold both in that order, and the `project.settings-changed` event names `writableFolders`

#### Scenario: Unsafe folders are refused
- **WHEN** the settings are changed with `writableFolders` `["/etc", "../x", "a//b", ".Git/hooks", "ok", "ok"]`
- **THEN** the change is refused with issues at indexes 0, 1, 2, 3 and 5, and the stored settings are unchanged

#### Scenario: Settings from before the field
- **WHEN** a project stored without `writableFolders` is read
- **THEN** its `writableFolders` is an empty list

## MODIFIED Requirements

### Requirement: Mode change does not touch running sessions
Changing project settings SHALL only write the project's rows and publish the `project.settings-changed` event; it MUST NOT create, end, steer or send input to any agent session, and the `@livespec/projects` package MUST NOT depend on `AgentSessionPort`. A setting change applies to sessions created after it, which read the project's current settings at creation; `writableFolders` is read each time an agent process is started, a resume included. A repository test MUST enforce the missing dependency.

#### Scenario: The package cannot reach sessions
- **WHEN** the repository tests scan the non-test modules of `packages/projects/src` for `AgentSessionPort`
- **THEN** none references it

#### Scenario: Only the event leaves the change
- **WHEN** a project's mode is changed with a wildcard handler subscribed to the event bus
- **THEN** the handler receives exactly one event, of type `project.settings-changed`

### Requirement: Project settings defaults
Project settings SHALL consist of `connection`, `orchestratorModel` (a `ModelRef`), `mode` (`budget`, `standard` or `premium`), `frontier` (boolean), `emptyTier` (`up` or `down`: the direction a session decision tries first when its tier has no eligible model), `planGate` (`always` or `on-escalation`), `dependencyBlock` (`start` or `build`), `specConcurrency` (`lock` or `detect`), `workflowPack` and `writableFolders` (a list of folders of the worktree that reviewers and verifiers may write to). Connection and orchestrator model have no default; `emptyTier` MUST default to `up`, `writableFolders` to an empty list, and the other settings MUST default to the workflow settings table.

#### Scenario: Defaults match the workflow settings table
- **WHEN** the settings of a newly added project are read
- **THEN** mode is `standard`, frontier is `false`, `emptyTier` is `up`, `planGate` is `always`, `dependencyBlock` is `start`, `specConcurrency` is `lock`, `workflowPack` is `agent-skills` and `writableFolders` is empty

#### Scenario: Tier down can be turned on
- **WHEN** the settings of a project are changed with `emptyTier` `down`
- **THEN** the stored settings hold `emptyTier` `down`, and the `project.settings-changed` event names `emptyTier`

#### Scenario: Non-boolean tier down is refused
- **WHEN** project settings are changed with the replaced setting `allowTierDown`, `true` or `"yes"`
- **THEN** the change is refused with `invalid-settings` and an issue at path `settings.allowTierDown`

#### Scenario: Unknown direction is refused
- **WHEN** project settings are changed with `emptyTier` `none`
- **THEN** the change is refused with `invalid-settings` and an issue at path `settings.emptyTier`

# project-settings Specification

## Purpose

Defines `@livespec/projects`, the Project aggregate of the livespec workbench: a project per forge repository with its integration branch and clone path under the projects root; project settings (connection, orchestrator model, mode, frontier switch, `planGate`, `dependencyBlock`, `specConcurrency`, workflow pack) with defaults from the workflow settings table; app settings (projects root, session limits); whole-input validation that reports every problem by field path; optimistic versions with a history per settings value; the `project.settings-changed` event, which never touches running sessions; SQLite persistence with in-memory fakes; and traced commands.

## Requirements


### Requirement: Projects package
The repository SHALL contain the workspace package `@livespec/projects` at `packages/projects`, following the workspace package conventions, with a root entry (domain types, validation, services, migrations, SQLite repositories) and a `@livespec/projects/fakes` entry (in-memory repositories).

#### Scenario: Entries are importable
- **WHEN** a test file in another workspace imports from `@livespec/projects` and `@livespec/projects/fakes` and the repository is type-checked and tested
- **THEN** type checking and the tests succeed

### Requirement: Pure domain modules
Modules under `packages/projects/src/domain/` MUST import only `@livespec/contracts` and other domain modules, and MUST NOT read the clock, generate ids or random values, or read the process environment; time and ids reach them as values. A repository test MUST enforce this.

#### Scenario: Domain modules stay pure
- **WHEN** the repository tests scan the non-test modules under `packages/projects/src/domain/` for other imports and for `Date.now()`, `new Date()` without arguments, `Math.random()`, `crypto.randomUUID()`, `Bun.` and `process.` uses
- **THEN** none is found

#### Scenario: A violation is reported
- **WHEN** the check is given a domain module that imports `kysely` or calls `Date.now()`
- **THEN** it reports that module's path

### Requirement: Project
A Project SHALL hold its id (`ProjectId`), its repository (forge `github` or `gitea`, host, owner, name), its integration branch, its clone path, its creation time and its project settings with their version. Host, owner, name and integration branch MUST be non-empty strings without control characters; owner and name MUST each be one path segment: no `/` or `\`, and no leading `.` (so `.` and `..` are refused).

#### Scenario: Repository with a path separator is refused
- **WHEN** a project is added with repository owner `acme/../../etc`
- **THEN** it is refused with an `invalid-settings` error whose issues include the path `repo.owner`, and no project is stored

#### Scenario: Unsafe repository segments are refused
- **WHEN** a project is added with owner `.hidden`, name `a\b` and integration branch `""`
- **THEN** it is refused with issues at the paths `repo.owner`, `repo.name` and `integrationBranch`

#### Scenario: Control character in the name is refused
- **WHEN** a project is added with repository name `api\u0007`
- **THEN** it is refused with an issue at the path `repo.name`

### Requirement: Adding a project
Adding a project SHALL take the repository, integration branch, connection and orchestrator model, and store the project with clone path `<projects root>/<owner>/<name>` (projects root from the current app settings) and settings version 1: the given connection and model plus the defaults. The project and its version 1 history entry MUST be written in one transaction; a `project.added` event SHALL be published after commit.

#### Scenario: Project is added with defaults and a clone path
- **WHEN** a project for `github.com/acme/api` with integration branch `main` is added while the projects root is `/home/u/ls_projects`
- **THEN** the stored project has clone path `/home/u/ls_projects/acme/api`, settings version 1 with the defaults, one history entry for version 1, and one `project.added` event is published for it

#### Scenario: Projects root change affects only later projects
- **WHEN** a project is added, then the projects root is changed to `/data/projects`, then a second project is added
- **THEN** the first project keeps its clone path and the second's clone path starts with `/data/projects/`

### Requirement: One project per repository
At most one project MUST exist per repository (host, owner and name). Adding a repository that already has a project SHALL be refused with a `project-exists` error and change nothing.

#### Scenario: Same repository twice is refused
- **WHEN** a project for `github.com/acme/api` is added twice
- **THEN** the second attempt fails with `project-exists`, one project exists and one `project.added` event was published

### Requirement: Listing projects
Listing projects SHALL return every stored project with its current settings, ordered by creation time and then by id, and an empty list when none exist. Projects created at the same instant SHALL list in the order they were created, because system ids follow creation order.

#### Scenario: Projects are listed in creation order
- **WHEN** projects for `github.com/acme/api` and then `github.com/acme/web` are added
- **THEN** listing returns both, `acme/api` first, each with its current settings version

#### Scenario: Projects created in the same instant
- **WHEN** projects for `github.com/acme/api` and then `github.com/acme/web` are added under a clock that returns one instant, with the system `IdGenerator`
- **THEN** listing returns `acme/api` first

#### Scenario: Empty list
- **WHEN** projects are listed on an empty database
- **THEN** the result is an empty list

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

### Requirement: Project references
`connection` and `workflowPack` SHALL be opaque references owned by other changes: non-empty strings; the target of `connection` is not checked here, and the target of `workflowPack` is checked only when a project's `workflowPack` is changed, by the pack switch guard of "Changing project settings". `orchestratorModel` MUST have an agent id that `parseId("agent", …)` accepts and a non-empty model id. Connection and orchestrator model MUST be given when a project is added.

#### Scenario: Missing connection is refused
- **WHEN** a project is added without a `connection`
- **THEN** it is refused with an issue at the path `connection`

### Requirement: Settings validation with field paths
Every input to adding a project, changing project settings and changing app settings SHALL be validated as a whole before anything is stored. Invalid input MUST be refused with one `invalid-settings` error whose `details.issues` lists every problem, each as a dotted field path from the input root and a message; unknown setting names are problems too. A refused input MUST NOT change stored data, append history or publish an event.

#### Scenario: Every invalid field is reported
- **WHEN** project settings are changed with `planGate` `sometimes` and `mode` `turbo`
- **THEN** the change is refused with `invalid-settings`, the issues name the paths `settings.planGate` and `settings.mode`, and the stored settings and history are unchanged

#### Scenario: Unknown setting is refused
- **WHEN** project settings are changed with a setting named `colour`
- **THEN** the change is refused with an issue at path `settings.colour`

#### Scenario: Invalid settings at add time are refused
- **WHEN** a project is added with an empty `connection` and an `orchestratorModel` with agent id `""` and an empty model id
- **THEN** it is refused with issues at the paths `connection`, `orchestratorModel.agentId` and `orchestratorModel.modelId`, and no project is stored

#### Scenario: Invalid app limit is refused
- **WHEN** app settings are changed with total sessions `0`
- **THEN** the change is refused with an issue at path `settings.limits.totalSessions`

### Requirement: Changing project settings
Changing project settings SHALL take the project id, the expected current settings version and a partial set of settings. When a value changes, it SHALL store the merged settings as the next version with a history entry and, after commit, publish one `project.settings-changed` event with the new version and changed names. A change that alters no value (an empty one included) SHALL succeed, storing and publishing nothing. An unknown project MUST be refused with `project-not-found`. When the patch changes `workflowPack`, the change SHALL ask the pack switch guard inside the unit of work that stores the settings, so that a holder committed at any moment before that unit begins refuses the switch, and no holder can be committed between the guard's answer and the write; the guard runs only after the version check has passed and the patch changes `workflowPack` to a different value; a refusal (`pack-switch-refused` naming the holders, or `pack-not-installed`; the holder refusal wins when both apply) MUST be returned unchanged, and the refused change MUST NOT store settings, append history or publish an event.

#### Scenario: Mode change emits an event
- **WHEN** the mode of a project at settings version 1 is changed from `standard` to `premium` with expected version 1
- **THEN** its settings are at version 2 with mode `premium`, and one `project.settings-changed` event is published with version 2 and changed names `["mode"]`

#### Scenario: Unchanged values store nothing
- **WHEN** a project's settings are changed with values equal to the current ones
- **THEN** the call succeeds, the settings version is unchanged, no history entry is added and no event is published

#### Scenario: Unknown project is refused
- **WHEN** the settings of a project id that does not exist are changed
- **THEN** the change fails with `project-not-found`

#### Scenario: Pack switch is refused while a holder exists
- **WHEN** the guard reports a holder for the project and the `workflowPack` setting is changed to another installed pack
- **THEN** the change fails with `pack-switch-refused` naming the holder, and the settings version, history and events are unchanged

#### Scenario: Pack switch without holders is stored
- **WHEN** the guard reports no holder and the `workflowPack` setting is changed to another installed pack
- **THEN** the settings are stored as the next version and `project.settings-changed` lists `workflowPack`

#### Scenario: Other settings are not guarded
- **WHEN** only `mode` is changed while a holder exists
- **THEN** the change succeeds

#### Scenario: Uninstalled pack is refused
- **WHEN** the guard reports that the target pack is not installed and `workflowPack` is changed to it
- **THEN** the change fails with `pack-not-installed` and nothing is stored

#### Scenario: Unchanged pack is not guarded
- **WHEN** `workflowPack` is patched to its current value while a holder exists
- **THEN** the call succeeds, storing and publishing nothing

#### Scenario: Version conflict wins over the guard
- **WHEN** the expected version is stale and the patch changes `workflowPack` while a holder exists
- **THEN** the change fails with `settings-conflict`

#### Scenario: Holder that appears before the write refuses the switch
- **WHEN** a project without holders is switched to another installed pack, and a Shaping of the project is opened after the command began and before its unit of work begins
- **THEN** the change fails with `pack-switch-refused` naming that Shaping, and the settings version, history and events are unchanged

### Requirement: Settings version conflicts
A change of project or app settings whose expected version differs from the stored version MUST be refused with `settings-conflict` and change nothing. The version is checked before the values are compared, so a stale change is refused even when it alters no value.

#### Scenario: Stale version is refused
- **WHEN** two changes are made to a project at version 1, each with expected version 1
- **THEN** the first succeeds and the second fails with `settings-conflict` and leaves version 2 unchanged

#### Scenario: Stale app settings version is refused
- **WHEN** app settings at version 2 are changed with expected version 1, with values equal to the current ones
- **THEN** the change fails with `settings-conflict`

### Requirement: Mode change does not touch running sessions
Changing project settings SHALL only write the project's rows and publish the `project.settings-changed` event; it MUST NOT create, end, steer or send input to any agent session, and the `@livespec/projects` package MUST NOT depend on `AgentSessionPort`. A setting change applies to sessions created after it, which read the project's current settings at creation; `writableFolders` is read each time an agent process is started, a resume included. A repository test MUST enforce the missing dependency.

#### Scenario: The package cannot reach sessions
- **WHEN** the repository tests scan the non-test modules of `packages/projects/src` for `AgentSessionPort`
- **THEN** none references it

#### Scenario: Only the event leaves the change
- **WHEN** a project's mode is changed with a wildcard handler subscribed to the event bus
- **THEN** the handler receives exactly one event, of type `project.settings-changed`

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

### Requirement: Settings history
Project settings and app settings SHALL each keep a history: one entry per stored version with the version number, the full settings, the dotted paths of the changed settings (for example `mode`, `limits.totalSessions`; empty for version 1) and the time it was stored. Listing a history SHALL return the entries newest first.

#### Scenario: History lists every version newest first
- **WHEN** a project is added and its mode is then changed twice
- **THEN** its history lists versions 3, 2 and 1 in that order, each with the full settings of that version, and version 1 has no changed names

### Requirement: Traced commands
Each command of the project and app settings services (adding and removing a project, changing project settings, ensuring and changing app settings) SHALL run inside a span of the injected `Tracer` named `projects.<command>`, with the project id as attribute `project.id` when known. A refused command SHALL record its error code as attribute `error.code`; a thrown error reaches the caller unchanged.

#### Scenario: Mode change is traced
- **WHEN** a project's mode is changed with a recording tracer
- **THEN** the tracer recorded one span `projects.change-settings` with attribute `project.id` equal to the project's id

#### Scenario: Refusal is visible on the span
- **WHEN** a project's settings are changed with a stale version and a recording tracer
- **THEN** the recorded span has attribute `error.code` `settings-conflict`

### Requirement: Persistence and fakes
Projects and settings SHALL be stored in the shared SQLite database through the module migration set `projects`. A stored settings value that no longer passes validation MUST make the read throw an error whose message contains the project id (or `app settings`), instead of returning the value; corrupt storage is a defect, not a domain outcome. A stored project settings value without `emptyTier`, written before the setting existed, SHALL read with `emptyTier` `down` when it holds `allowTierDown` `true`, and with `up` when it holds `false` or no `allowTierDown`; the read value MUST NOT hold `allowTierDown`. The same SHALL hold for the settings history. A stored value that holds both MUST fail the read. The `fakes` entry SHALL provide in-memory repositories, and they and the SQLite repositories SHALL pass the same repository contract tests.

#### Scenario: Settings round-trip through SQLite
- **WHEN** a project is added and every project setting is changed to a non-default value on a test store, and the project is read back through a new repository instance
- **THEN** the read settings equal the written ones

#### Scenario: Corrupt stored settings fail the read
- **WHEN** the stored settings JSON of a project is overwritten with `{"mode":"turbo"}` and the project is read
- **THEN** the read throws an error whose message contains the project id

#### Scenario: Settings stored before the setting existed
- **WHEN** the stored settings JSON of a project holds every other setting and neither `emptyTier` nor `allowTierDown`, and the project is read
- **THEN** the read succeeds with `emptyTier` `up`

#### Scenario: Fake and SQLite repositories behave alike
- **WHEN** the repository contract tests run against the in-memory and the SQLite repositories
- **THEN** both pass

#### Scenario: Replaced setting is read
- **WHEN** the stored settings JSON of one project holds `allowTierDown` `true` and of another `false`, both without `emptyTier`
- **THEN** they read with `emptyTier` `down` and `up`

#### Scenario: Corrupt replaced setting fails the read
- **WHEN** the stored settings JSON of a project holds `allowTierDown` `"yes"` and no `emptyTier`, and the project is read
- **THEN** the read throws an error whose message contains the project id

#### Scenario: Older history is read
- **WHEN** a version of the settings history was stored with `allowTierDown` `true`
- **THEN** it reads with `emptyTier` `down`

#### Scenario: Both settings stored fail the read
- **WHEN** the stored settings JSON of a project holds `emptyTier` `up` and `allowTierDown` `true`, and the project is read
- **THEN** the read throws an error whose message contains the project id

### Requirement: Removing a project
Removing a project SHALL delete the project, its settings and settings history and record `project.removed` with its repository in one transaction, publishing it after commit. The same transaction SHALL first read the project's holders; when there is any, the removal MUST fail with `project-held`, with every holder in `details.holders` and the message "The project cannot be deleted while work is in progress:" followed by every holder as `<kind> <title or id>`, separated by commas, and MUST change nothing and publish no event. Removing an id that has no project MUST fail with `project-not-found` and change nothing, even when a holder still names that id. Removal MUST NOT touch any file on disk and SHALL delete only what the projects module stores. The in-memory and SQLite repositories SHALL pass the same contract tests for it.

#### Scenario: Removed project is gone
- **WHEN** a project for `github.com/acme/api` is added and then removed
- **THEN** listing projects returns no project, reading its id fails with `project-not-found`, its history is empty and one `project.removed` event with repository `github.com/acme/api` is published

#### Scenario: Repository can be added again after removal
- **WHEN** a project for `github.com/acme/api` is added, removed and added again
- **THEN** the second add succeeds with a new project id

#### Scenario: Unknown project
- **WHEN** a project id that was never added is removed
- **THEN** the result is `project-not-found` and no event is published

#### Scenario: Removal is traced
- **WHEN** a project is removed with a recording tracer
- **THEN** the tracer recorded one span `projects.remove` with attribute `project.id` equal to the project's id

#### Scenario: Removal leaves the clone folder alone
- **WHEN** a project whose clone path exists on disk is removed
- **THEN** the clone path still exists with its contents unchanged

#### Scenario: Held project is not removed
- **WHEN** a project with the holders change `c1` titled "Rate limit" and Shaping `s1` without a title is removed
- **THEN** the result is `project-held` with the message "The project cannot be deleted while work is in progress: change Rate limit, shaping s1", the project and its history are still stored and no event is published

#### Scenario: Holder that appears before the removal refuses it
- **WHEN** a project without holders is removed, and a Shaping of the project is opened after the command began and before its unit of work begins
- **THEN** the result is `project-held` naming that Shaping, the project is still stored and no `project.removed` event is published

#### Scenario: Missing project with a holder
- **WHEN** a project id that has no project but is named by a holder is removed
- **THEN** the result is `project-not-found`

### Requirement: Orchestrator model guard
The project service SHALL accept an optional orchestrator model guard that answers whether a `ModelRef` is in the orchestrator pool. When one is bound, adding a project MUST ask it for the given orchestrator model, and changing project settings MUST ask it when the patch changes `orchestratorModel` to a value different from the current one, after the version check has passed. A refusal MUST be returned as `model-not-in-pool` and the refused command MUST NOT store a project or settings, append history or publish an event. Settings validation (`invalid-settings`) runs before the guard, and the guard is asked outside the settings unit of work. When a patch changes both `workflowPack` and `orchestratorModel` and both guards refuse, the pack switch refusal wins: a model refusal is returned only after the project, its version and the pack switch have been checked in that unit. Without a guard, the orchestrator model is checked only for shape.

#### Scenario: Project with a model outside the pool is refused
- **WHEN** the guard reports `pi-ai`/`acme/none` is not in the pool and a project is added with that orchestrator model
- **THEN** the result is an error with code `model-not-in-pool`, no project is stored and no event is published

#### Scenario: Project with a pool model is added
- **WHEN** the guard accepts `pi-ai`/`local/m-1` and a project is added with that orchestrator model
- **THEN** the project is stored and one `project.added` event is published

#### Scenario: Malformed model is refused before the guard
- **WHEN** a project is added with an orchestrator model whose model id is empty and the guard refuses every model
- **THEN** the result is an error with code `invalid-settings`, not `model-not-in-pool`

#### Scenario: Pack refusal wins over the model guard
- **WHEN** the pack switch guard reports a holder, the model guard refuses `pi-ai`/`acme/none`, and one patch changes `workflowPack` and `orchestratorModel` to those values
- **THEN** the change fails with `pack-switch-refused`

#### Scenario: Orchestrator model change to a pool model is stored
- **WHEN** the guard accepts `pi-ai`/`local/m-2` and a project's `orchestratorModel` is changed to it with the current version
- **THEN** the settings are stored as the next version and `project.settings-changed` lists `orchestratorModel`

#### Scenario: Orchestrator model change outside the pool is refused
- **WHEN** the guard refuses `pi-ai`/`acme/none` and a project's `orchestratorModel` is changed to it
- **THEN** the result is an error with code `model-not-in-pool`, and the settings version, history and events are unchanged

#### Scenario: Unchanged orchestrator model is not guarded
- **WHEN** the guard refuses every model and a project's `orchestratorModel` is patched to its current value together with a mode change
- **THEN** the call succeeds and the mode change is stored

#### Scenario: Version conflict wins over the model guard
- **WHEN** the expected version is stale and the patch changes `orchestratorModel` to a model the guard refuses
- **THEN** the change fails with `settings-conflict`

### Requirement: Discarding a project
The project service SHALL offer `discard`, which removes a project as *Removing a project* specifies but MUST NOT read its holders. It is for a project whose setup failed and for the development fixture reset; a delete requested by the user MUST use `remove`. An id that has no project MUST fail with `project-not-found`.

#### Scenario: Held project is discarded
- **WHEN** a project that has a holder is discarded
- **THEN** the project and its settings history are gone and one `project.removed` event is published

#### Scenario: Unknown project is not discarded
- **WHEN** a project id that was never added is discarded
- **THEN** the result is `project-not-found` and no event is published

#### Scenario: Discard is traced
- **WHEN** a project is discarded with a recording tracer
- **THEN** the tracer recorded one span `projects.discard` with attribute `project.id` equal to the project's id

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

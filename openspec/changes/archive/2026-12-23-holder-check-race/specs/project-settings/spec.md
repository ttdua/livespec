## MODIFIED Requirements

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

## ADDED Requirements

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

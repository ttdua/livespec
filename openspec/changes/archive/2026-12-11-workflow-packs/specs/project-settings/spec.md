## MODIFIED Requirements

### Requirement: Project references
`connection` and `workflowPack` SHALL be opaque references owned by other changes: non-empty strings; the target of `connection` is not checked here, and the target of `workflowPack` is checked only when a project's `workflowPack` is changed, by the pack switch guard of "Changing project settings". `orchestratorModel` MUST have an agent id that `parseId("agent", …)` accepts and a non-empty model id. Connection and orchestrator model MUST be given when a project is added.

#### Scenario: Missing connection is refused
- **WHEN** a project is added without a `connection`
- **THEN** it is refused with an issue at the path `connection`


### Requirement: Changing project settings
Changing project settings SHALL take the project id, the expected current settings version and a partial set of settings. When a value changes, it SHALL store the merged settings as the next version with a history entry and, after commit, publish one `project.settings-changed` event with the new version and changed names. A change that alters no value (an empty one included) SHALL succeed, storing and publishing nothing. An unknown project MUST be refused with `project-not-found`. When the patch changes `workflowPack`, the change SHALL first ask the pack switch guard, when one is bound; the guard runs only after the version check has passed and the patch changes `workflowPack` to a different value; a refusal (`pack-switch-refused` naming the holders, or `pack-not-installed`; the holder refusal wins when both apply) MUST be returned unchanged, and the refused change MUST NOT store settings, append history or publish an event.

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

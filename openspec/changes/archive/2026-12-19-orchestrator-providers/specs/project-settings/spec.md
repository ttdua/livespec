## ADDED Requirements

### Requirement: Orchestrator model guard
The project service SHALL accept an optional orchestrator model guard that answers whether a `ModelRef` is in the orchestrator pool. When one is bound, adding a project MUST ask it for the given orchestrator model, and changing project settings MUST ask it when the patch changes `orchestratorModel` to a value different from the current one, after the version check has passed. A refusal MUST be returned as `model-not-in-pool` and the refused command MUST NOT store a project or settings, append history or publish an event. Settings validation (`invalid-settings`) runs before the guard, and the guard is asked outside the settings unit of work. When a patch changes both `workflowPack` and `orchestratorModel` and both guards refuse, the pack switch refusal wins. Without a guard, the orchestrator model is checked only for shape.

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

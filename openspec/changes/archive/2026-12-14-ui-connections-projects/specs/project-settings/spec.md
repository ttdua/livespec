## ADDED Requirements

### Requirement: Removing a project
Removing a project SHALL delete the project, its settings and settings history and record `project.removed` with its repository in one transaction, publishing it after commit. Removing an id that has no project MUST fail with `project-not-found` and change nothing. Removal MUST NOT touch any file on disk and SHALL delete only what the projects module stores. The in-memory and SQLite repositories SHALL pass the same contract tests for it.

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

## MODIFIED Requirements

### Requirement: Traced commands
Each command of the project and app settings services (adding and removing a project, changing project settings, ensuring and changing app settings) SHALL run inside a span of the injected `Tracer` named `projects.<command>`, with the project id as attribute `project.id` when known. A refused command SHALL record its error code as attribute `error.code`; a thrown error reaches the caller unchanged.

#### Scenario: Mode change is traced
- **WHEN** a project's mode is changed with a recording tracer
- **THEN** the tracer recorded one span `projects.change-settings` with attribute `project.id` equal to the project's id

#### Scenario: Refusal is visible on the span
- **WHEN** a project's settings are changed with a stale version and a recording tracer
- **THEN** the recorded span has attribute `error.code` `settings-conflict`

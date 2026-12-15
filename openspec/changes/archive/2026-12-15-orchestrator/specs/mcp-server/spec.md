## MODIFIED Requirements

### Requirement: Session bindings
A session binding SHALL hold one session id, one project, one subject, one role and one task id. The subject SHALL be the bound project when the role is `orchestrator`, and a Shaping or a change for every other role. Issuing a token MUST be refused with error code `invalid-binding` when the role is `orchestrator`, which uses the registry in-process, when the task id is not 1 to 200 characters, or when the subject is a project.

#### Scenario: Orchestrator gets no token
- **WHEN** a token is requested for role `orchestrator`
- **THEN** it is refused with `invalid-binding`

#### Scenario: Empty task id is refused
- **WHEN** a token is requested for role `main` with task id `""`
- **THEN** it is refused with `invalid-binding`

#### Scenario: Worker binding with a project subject is refused
- **WHEN** a token is requested for role `main` with the project `p1` as subject
- **THEN** it is refused with `invalid-binding`

#### Scenario: Orchestrator calls in-process with a project subject
- **WHEN** a tool allowed for role `orchestrator` is called through the dispatcher with a binding of role `orchestrator` whose subject is project `p1`
- **THEN** the handler runs with that binding

### Requirement: Status tool
`get_status` SHALL take no arguments and SHALL return the bound subject's status from the `StatusReader` port: subject kind, id and title, phase, derived status, open requests, units with their states and the actions allowed now. For a project subject the status SHALL hold the project as subject, an empty phase and status, its open requests, and as units its changes that are not closed and its open Shapings with their derived statuses. A port error MUST be answered as `failed` with its code.

#### Scenario: Status of the bound subject
- **WHEN** a `main` session bound to change `c1` calls `get_status` and the in-memory status reader holds a status for `c1`
- **THEN** the result is `ok` with that status

#### Scenario: Status port error
- **WHEN** the status reader answers `not-found` for the bound subject
- **THEN** the result of `get_status` is `failed` with code `not-found`

#### Scenario: Status of a project subject
- **WHEN** an `orchestrator` binding for project `p1` calls `get_status` and the in-memory status reader holds a project status for `p1`
- **THEN** the result is `ok` with subject kind `project` and that status

## MODIFIED Requirements

### Requirement: Status tool
`get_status` SHALL take no arguments and SHALL return the bound subject's status from the `StatusReader` port: subject kind, id and title, phase, derived status, open requests, units with their states and the actions allowed now. For a project subject the status SHALL hold the project as subject, an empty phase and status, its open requests, and as units its changes that are not closed and its open Shapings with their derived statuses and, when they have any, their issue numbers. A port error MUST be answered as `failed` with its code.

#### Scenario: Status of the bound subject
- **WHEN** a `main` session bound to change `c1` calls `get_status` and the in-memory status reader holds a status for `c1`
- **THEN** the result is `ok` with that status

#### Scenario: Status port error
- **WHEN** the status reader answers `not-found` for the bound subject
- **THEN** the result of `get_status` is `failed` with code `not-found`

#### Scenario: Status of a project subject
- **WHEN** an `orchestrator` binding for project `p1` calls `get_status` and the in-memory status reader holds a project status for `p1`
- **THEN** the result is `ok` with subject kind `project` and that status

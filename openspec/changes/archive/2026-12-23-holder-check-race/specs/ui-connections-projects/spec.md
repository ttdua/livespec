## MODIFIED Requirements

### Requirement: Failed or cancelled clone removes the project
When the clone of a project added by Add project fails or is cancelled, the application SHALL remove that project with `ProjectService.discard`, without a holder check, before the job's outcome becomes `failed` or `cancelled`, so the repository can be added again (a failing removal is logged and does not change the outcome), and the progress page SHALL show the failure code, or the cancel, with a link back to Add project.

#### Scenario: Wrong token
- **WHEN** the user adds a project whose clone fails with `unauthorized`
- **THEN** the progress page shows `unauthorized` with a link back to Add project, and the project list does not contain the project

#### Scenario: Retry after a failure
- **WHEN** a clone of `github.com/acme/api` failed and the user adds `github.com/acme/api` again
- **THEN** the add is accepted and a new clone starts

#### Scenario: Removal failure is logged
- **WHEN** a clone fails and removing the project throws
- **THEN** the job outcome is the clone's failure code and the removal failure is logged at `error`

#### Scenario: Existing clone is reused
- **WHEN** `/home/u/ls_projects/acme/api` already holds a clone of `https://github.com/acme/api` and the user adds the project
- **THEN** the progress page shows the project ready without cloning

#### Scenario: Held project is still removed after a failed clone
- **WHEN** a clone fails while the project already has a holder
- **THEN** the project is removed and the progress page shows the failure code

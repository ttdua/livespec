## MODIFIED Requirements

### Requirement: Work in progress blocks the delete
A project SHALL NOT be deleted while it has holders: started changes, queued or active Shapings, and any other holder source of the workflow pack guard; the delete MUST read the same holder sources as that guard, inside the unit of work that removes the project. While the project has holders, the `Delete project` button MUST be disabled and the section SHALL show "The project cannot be deleted while work is in progress." followed by one line per holder (`<kind>: <title or id>`). A first clone still running is not a holder.

#### Scenario: Held project cannot be deleted
- **WHEN** the user opens the settings of project `acme/settings-held`, whose change "Rate limit" is started
- **THEN** `Delete project` is disabled and the `Maintenance` section shows "The project cannot be deleted while work is in progress." and `change: Rate limit`

#### Scenario: Work that starts during the delete keeps the project
- **WHEN** a change of a project without holders is started after its delete began and before the delete's unit of work begins
- **THEN** the delete is refused with `project-held` naming that change, and the project is still listed

### Requirement: Server refuses a held delete
A delete request that reaches the server while the project has holders MUST remove nothing and MUST publish no event, and SHALL refuse the form with the message "The project cannot be deleted while work is in progress:" followed by every holder as `<kind> <title or id>`, separated by commas. After a refusal the form SHALL re-read the settings page; when the project is gone by then, the form SHALL behave as for a project id that no longer exists (refresh `getProjects()` and redirect with status 303 to `/`) and MUST NOT answer 404.

#### Scenario: Server refuses a held project
- **WHEN** the delete form is submitted for a project with the started change "Rate limit"
- **THEN** the form fails with a message containing "Rate limit", the project is still listed and no `project.removed` event is published

#### Scenario: Project gone after a refusal
- **WHEN** a delete is refused because of a holder and the project no longer exists when the settings page is read again
- **THEN** the outcome of the form is the same as for an already deleted project: the list is refreshed and the user is redirected to `/`

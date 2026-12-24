# project-delete Specification

## Purpose

Defines how the user deletes a project of the livespec workbench from its settings page. A `Delete project` action in the `Maintenance` section has an inline confirmation that names the repository and says that the clone folder stays on disk. The delete is refused while the project has work in progress (started changes, queued or active Shapings, the same holders as the workflow pack guard), both in the UI and on the server. The `deleteProject` form removes the project through `ProjectService.remove`, refreshes the project list in the same request and redirects to it. The delete keeps files on disk and data owned by other modules.

## Requirements

### Requirement: Delete project action
The `Maintenance` section of the project settings page SHALL offer a `Delete project` button after "Init specs". Clicking it MUST NOT delete anything. It SHALL show the confirmation "Delete <owner>/<name>? The clone folder <clonePath> stays on disk." with a `Confirm delete` button and a `Cancel` button. `Cancel` SHALL hide the confirmation and change nothing.

#### Scenario: Confirmation names the repository
- **WHEN** the user clicks `Delete project` in the settings of project `acme/settings-a`
- **THEN** the section shows "Delete acme/settings-a? The clone folder /home/u/ls_projects/acme/settings-a stays on disk." with `Confirm delete` and `Cancel`

#### Scenario: Cancel keeps the project
- **WHEN** the user clicks `Delete project` and then `Cancel` in the settings of project `acme/settings-a`
- **THEN** the confirmation is gone, the URL is still `/projects/<id>/settings`, and `/` still lists `github.com/acme/settings-a`

### Requirement: Deleting a project
Confirming SHALL remove the project, its settings and its settings history through `ProjectService.remove`, which publishes `project.removed`. The delete SHALL be the `form` `deleteProject({ projectId })` of the settings remote functions, with a Valibot schema. After a successful removal, the same request SHALL refresh `getProjects()` and redirect with status 303 to `/`. A delete of a project id that no longer exists SHALL also redirect to `/`.

#### Scenario: Deleted project leaves the list
- **WHEN** the user deletes project `acme/settings-a` from its settings and confirms
- **THEN** the URL is `/` and the project list no longer contains `github.com/acme/settings-a` but still contains `github.com/acme/settings-held`

#### Scenario: List refreshed in the same request
- **WHEN** the delete form is submitted for a project with no work in progress
- **THEN** its response carries the refreshed `getProjects()` value without the project, and the network log shows no `getProjects` request after the form response while `/` shows the list

#### Scenario: Already deleted project
- **WHEN** the settings page of a project is open in two tabs, the project is deleted in one tab, and the delete is then confirmed in the other
- **THEN** the second tab is redirected to `/` without an error, its project list no longer contains the project, and only one `project.removed` event is published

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

### Requirement: Delete keeps files and other data
Deleting a project MUST NOT remove or change any file on disk, including the clone folder and the change worktrees under it. It MUST NOT delete data owned by other modules (changes, Shapings, requests, durable docs, usage records). A later Add project of the same repository SHALL create a new project id and reuse the existing clone folder as Add project specifies.

#### Scenario: Clone folder survives
- **WHEN** a project whose clone path exists on disk is deleted through the delete form
- **THEN** the clone path still exists with its contents unchanged

#### Scenario: Other modules' data is kept
- **WHEN** a project with a closed change and usage records is deleted
- **THEN** the change can still be read by its id and the usage records are still stored with the old project id

#### Scenario: Re-adding after delete
- **WHEN** a project for `github.com/acme/settings-a` is deleted through the delete form and the same repository is added again
- **THEN** the add is accepted with a new project id

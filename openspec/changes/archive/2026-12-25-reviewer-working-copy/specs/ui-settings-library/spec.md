## ADDED Requirements

### Requirement: Writable folders section
The `Writable folders` section of the project settings page SHALL show the project's `writableFolders` in one text field, one path per line, say that reviewers and verifiers may write to these folders besides the build folders git ignores, and let the user save the list. Blank lines and spaces around a path SHALL be dropped. A refused save SHALL show each issue with the path it is about, or the refusal's message, and keep the text the user entered.

#### Scenario: Save a writable folder
- **WHEN** the user enters `node_modules/.cache` in the `Writable folders` section and saves
- **THEN** the section shows `node_modules/.cache`, and after a reload it still does

#### Scenario: Refused writable folder
- **WHEN** the user enters `../outside` and saves
- **THEN** the section shows an issue naming `../outside`, the field still holds it, and after a reload the stored list is unchanged

## MODIFIED Requirements

### Requirement: Settings areas
The application SHALL have an app settings page at `/settings` with the tabs `App`, `Skills` and `MCP servers`, in that order, the tab kept in the URL (`?tab=app|skills|mcp`, `app` by default), and a project settings page at `/projects/<id>/settings` with the sections `Workflow pack`, `Skills`, `MCP servers`, `Runtime tools`, `Writable folders` and `Maintenance`, in that order. The home page MUST link to `/settings` and the project header MUST link to the project settings page, both with the text `Settings`. An unknown or malformed project id on the project settings page SHALL give a 404 "Project not found" page.

#### Scenario: Open the app settings
- **WHEN** the user clicks `Settings` on the home page
- **THEN** the URL is `/settings`, the tabs `App`, `Skills`, `MCP servers` are shown in that order and `App` is selected

#### Scenario: Open the project settings
- **WHEN** the user clicks `Settings` in the header of a project
- **THEN** the URL is `/projects/<id>/settings` and the sections `Workflow pack`, `Skills`, `MCP servers`, `Runtime tools`, `Writable folders`, `Maintenance` are shown in that order

#### Scenario: Unknown project settings
- **WHEN** `/projects/<id>/settings` is requested for an id with no project
- **THEN** the response status is 404 and the page says "Project not found"

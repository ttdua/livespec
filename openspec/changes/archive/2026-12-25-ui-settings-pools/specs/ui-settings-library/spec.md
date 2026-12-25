## MODIFIED Requirements

### Requirement: Settings areas
The application SHALL have the app settings pages `App` (`/settings`), `Pools` (`/settings/pools`), `Deciders` (`/settings/deciders`), `Skills` (`/settings/skills`) and `MCP servers` (`/settings/mcp`), which this specification also calls tabs, each at its own path under one layout whose navigation links them in that order and marks the current one, and a project settings page at `/projects/<id>/settings` with the sections `Workflow pack`, `Models`, `Skills`, `MCP servers`, `Runtime tools`, `Writable folders` and `Maintenance`, in that order. The home page MUST link to `/settings` and the project header MUST link to the project settings page, both with the text `Settings`. An unknown or malformed project id on the project settings page SHALL give a 404 "Project not found" page.

#### Scenario: Open the app settings
- **WHEN** the user clicks `Settings` on the home page
- **THEN** the URL is `/settings`, the navigation shows `App`, `Pools`, `Deciders`, `Skills`, `MCP servers` in that order and `App` is current

#### Scenario: Switch the settings page
- **WHEN** the user clicks `Skills` in the settings navigation
- **THEN** the URL is `/settings/skills`, `Skills` is current, and after a reload the same page is shown

#### Scenario: Open the project settings
- **WHEN** the user clicks `Settings` in the header of a project
- **THEN** the URL is `/projects/<id>/settings` and the sections `Workflow pack`, `Models`, `Skills`, `MCP servers`, `Runtime tools`, `Writable folders`, `Maintenance` are shown in that order

#### Scenario: Unknown project settings
- **WHEN** `/projects/<id>/settings` is requested for an id with no project
- **THEN** the response status is 404 and the page says "Project not found"

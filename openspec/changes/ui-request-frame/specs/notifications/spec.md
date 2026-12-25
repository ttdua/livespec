## MODIFIED Requirements

### Requirement: Notification links
Every notification SHALL open the dialog of the item it is about through the shell's deep-link format: `<origin>/projects/<projectId>?d=request:<requestId>` for a request, and `<origin>/projects/<projectId>?d=<kind>:<id>` with the dialog reference the problem names for a system problem. A desktop notification MUST use the origin the daemon listens on and opens a new dialog stack; a browser notification opens the dialog on top of the tab's current stack.

#### Scenario: Link of a request
- **WHEN** request `r-7` of project `p-1` notifies and the daemon listens on `http://127.0.0.1:4310`
- **THEN** the notification's link is `http://127.0.0.1:4310/projects/p-1?d=request:r-7`

#### Scenario: Opening a notification link opens the request dialog
- **WHEN** the user opens the link of a notification for a waiting request of a project
- **THEN** the project screen is shown with exactly one dialog open, for kind `request` and that request's id, showing its ask

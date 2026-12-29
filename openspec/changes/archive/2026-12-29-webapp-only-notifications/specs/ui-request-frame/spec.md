## MODIFIED Requirements

### Requirement: Request dialog
Every request SHALL open in the dialog kind `request`, whose id is the request id and whose breadcrumb title is the ask. Request cards and chips (also the chip of a waiting request on a timeline row), `Waiting for you` rows, related rows and deep links SHALL open it. An id that names no request SHALL show the "Not found" dialog.

#### Scenario: Request opens from the chat
- **WHEN** the user clicks the Request card `Which header is trusted?` in the chat
- **THEN** the dialog of that request opens on top of the chat and shows its ask

#### Scenario: Waiting row opens the request
- **WHEN** the user clicks the question `Which header is trusted?` in `Waiting for you` of the chat
- **THEN** the dialog of that request opens on top of the chat

#### Scenario: Unknown request
- **WHEN** a URL names a `request` dialog whose id is no request
- **THEN** the "Not found" dialog naming `request` and that id is shown

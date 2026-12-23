## MODIFIED Requirements

### Requirement: Change row details
A change row SHALL show the change name, the issue numbers linked to the change, by the Shapings that created or amended it or by a chat message attached to it, each once in ascending order (none when nothing links one), and a status line that lists every status reason of the change with its detail.

#### Scenario: Row shows every reason
- **WHEN** the user opens the Changes view and a started, paused change `auth-refresh` covering issue #15 has an open request "Define gate to review" and an external wait "CI running"
- **THEN** its row shows the waiting dot, `auth-refresh`, `#15` and a status line with the open request, `paused` and the external wait

#### Scenario: Issue attached from the chat
- **WHEN** the user opens the Changes view and a chat message was attached to change `per-ip-cap` naming issue #12
- **THEN** the row of `per-ip-cap` shows `#12`

### Requirement: Board updates live
While a board view is open, its rows SHALL update without a reload or polling after any event of the project of these types: `change.*`, `shaping.*`, `request.*`, `session.created`, `session.ended`, `pull-request.checks-changed`, `verify.finished`, `unit.attempt-finished` and `message.routed`.

#### Scenario: New waiting reason appears live
- **WHEN** the Changes view is open and a request for change `auth-refresh` is opened on the server
- **THEN** the row of `auth-refresh` gains the waiting dot and moves to the top of its group without a reload

#### Scenario: Created change appears live
- **WHEN** the Changes view is open and a change is created in the project on the server
- **THEN** it appears in `Not started` without a reload

#### Scenario: Linked issue appears live
- **WHEN** the Changes view is open and a message is attached to change `per-ip-cap` naming issue #12 on the server
- **THEN** the row of `per-ip-cap` gains `#12` without a reload

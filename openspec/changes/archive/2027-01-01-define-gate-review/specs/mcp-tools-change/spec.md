## MODIFIED Requirements

### Requirement: Allowed actions and requested changes in a status
The allowed actions of a status SHALL be, sorted by name, exactly the tools of the caller's role that have a state check and whose check would allow the call now. An open request that awaits a revision SHALL be listed with the user's notes and comments of its last closed round, each comment with its target, its text and its label when it has one, so that a session that did not read them can act on them.

#### Scenario: Listed exactly when allowed
- **WHEN** the status is read by a `main`, a `shaping` and a `scout` session in every state their checks distinguish
- **THEN** a tool is listed exactly when calling it with valid arguments is not `refused`

#### Scenario: Notes of Request changes
- **WHEN** the user requests changes on the Define gate with notes `Split the scenario`, the main session is replaced, and the new session calls `get_status`
- **THEN** the gate is listed as awaiting a revision with the notes `Split the scenario`

#### Scenario: Comment of Request changes
- **WHEN** Request changes is stored on the Define gate with the comment `Name the limit` labelled `Per-IP cap`, and the main session calls `get_status`
- **THEN** the gate lists that comment with its target, label and text

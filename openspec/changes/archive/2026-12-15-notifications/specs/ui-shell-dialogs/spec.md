## MODIFIED Requirements

### Requirement: Waiting-for-you badge
The project screen SHALL show a badge reading `<n> waiting for you` with the number of open requests waiting for the user in that project, read from the `AttentionSource` port, and SHALL hide the badge when the number is 0. The number MUST update live, without reloading or polling, when a `request.opened`, `request.revised`, `request.changes-requested`, `request.answered` or `request.withdrawn` event of that project is published. The composition root binds the attention source as the `composition-root` capability defines.

#### Scenario: Badge shows the count
- **WHEN** the bound `AttentionSource` reports 2 for the project
- **THEN** the project screen shows the badge "2 waiting for you"

#### Scenario: Badge hidden at zero
- **WHEN** the bound `AttentionSource` reports 0 for the project
- **THEN** no waiting-for-you badge is shown

#### Scenario: Badge updates live
- **WHEN** the project screen is open, the count changes from 1 to 2 and a `request.opened` event of that project is published
- **THEN** the badge shows 2 without a page reload

#### Scenario: Badge drops when a request stops waiting
- **WHEN** the project screen is open, the count changes from 2 to 1 and a `request.withdrawn` event of that project is published, and in a second case a `request.changes-requested` event
- **THEN** the badge shows 1 without a page reload

#### Scenario: Other projects' events are ignored
- **WHEN** a `request.opened` event of another project is published
- **THEN** the `AttentionSource` of the open project is not read again

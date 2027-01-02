## ADDED Requirements

### Requirement: Plan gate that cannot be approved
When the approval of a Plan gate is refused with `gate-conditions-unmet`, the dialog SHALL say that the plan cannot be approved as it is and that changes can be requested, keep the input, and leave the gate open. When only base runs that are still going refuse it, the dialog SHALL say to wait for them instead. It MUST NOT show item ids.

#### Scenario: Approval while a run is going
- **WHEN** an approval is refused only for `base-run-pending`
- **THEN** the message is `The checks on the base are still running. Try again when they have ended.`

#### Scenario: Approval of a plan with a gap
- **WHEN** the refusal `gate-conditions-unmet` of the approval of a Plan gate is shown
- **THEN** the message is `The plan cannot be approved as it is. Request changes to have it fixed.`

## MODIFIED Requirements

### Requirement: Main view per request kind
A request kind SHALL be able to register one main view, which the frame shows between the evidence and the briefing. The view SHALL be given the request's content, the answer draft with its comments and edits, whether the content is stale and whether an answer is being sent, and SHALL report the content version it shows with what it adds to the answer. Comments and edits MUST NOT change while an answer is being sent. The view SHALL read its content again when the version of the shown request moves, so new content waits for the reload and an answer shows what it stored. A second, different registration for a kind MUST fail. The Question SHALL need none; the Shaping review and the Define gate have theirs (see `ui-review-shaping-define`), and so has the Plan gate (see `ui-review-plan`). A kind without a registration SHALL say that its own view is not available yet and point to the evidence, and SHALL still be answerable.

#### Scenario: Kind without a view
- **WHEN** the user opens a Ship gate while no view is registered for it, chooses `Approve` and submits
- **THEN** the dialog said that its own view is not available yet, and now shows the answer `Approve`

#### Scenario: Registering a view
- **WHEN** a view is registered for `ship-gate`, and then another one for `ship-gate`
- **THEN** the first is found for `ship-gate`, and the second registration throws

#### Scenario: Shortcut in a view's editor
- **WHEN** `Approve` is chosen and `Ctrl+Enter` is pressed in a comment box of a Define gate
- **THEN** the request is not answered

#### Scenario: Locked while sending
- **WHEN** the answer of a Define gate with a comment is on its way
- **THEN** the comment can be neither edited nor removed and no comment can be added until the response arrives

### Requirement: Request evidence
The dialog SHALL list every evidence reference as a reference chip, which opens its item as chips do; a session SHALL be a button that opens the session's dialog. A livespec chip SHALL say `changed` when its item changed since the request was asked, except for a change; an issue or pull request chip shows its current state, as "Forge reference chips" says. A livespec item that is not in the index SHALL show its kind in words and `not found`.

#### Scenario: Evidence opens on top
- **WHEN** the user types a note, clicks the evidence chip `Per-IP cap` and then closes the requirement's dialog
- **THEN** the requirement's dialog opened on top, and the request shows the note as it was

#### Scenario: Changed evidence is marked
- **WHEN** a question cites requirement `Per-IP cap` at version 2, the requirement is now at version 3, and the dialog is opened
- **THEN** its chip says `changed`

#### Scenario: Change evidence is not marked
- **WHEN** a question cites its change at version 4 and the change is now at version 9
- **THEN** the chip of the change does not say `changed`

#### Scenario: Cited session opens its dialog
- **WHEN** a question cites a session, and its button `Session` is clicked
- **THEN** the dialog of that session is on top, and closing it shows the question again

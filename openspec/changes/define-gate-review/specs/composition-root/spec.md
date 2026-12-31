## ADDED Requirements

### Requirement: Answer checks wiring
The composition root SHALL bind the `AnswerUnits` port of the user answers to an adapter that opens one transaction on the app store and reads the evidence, the drafts, the review findings and the conditions of a Define gate through it, resolving references as the reference search does. Only the user answers SHALL take that port. A findings or conditions adapter given to the app SHALL replace that check.

#### Scenario: Spec edited during an approval
- **WHEN** the wired app holds an open Define gate, the user's approval is sent with the content version read before, and the agent's edit of the spec delta is stored before the answer
- **THEN** the result is `stale`, the gate is open and the delta holds the edit; after reading again the approval succeeds

#### Scenario: Cited requirement edited during an answer
- **WHEN** a question cites a requirement and a merge gives it a new version after the answer was sent and before it is stored
- **THEN** the result is `stale`

### Requirement: Reviewed proposal wiring
The `ReviewedShapings` adapter SHALL hand the notes, comments and reviewed proposal of an answer to the Shapings review entry, and SHALL report its refusal `names-changed` as names that changed.

#### Scenario: Approval with edits in the app
- **WHEN** a brief proposing `rate-limit` is approved in the wired app with the name `request-limit`, notes and a comment on it, and the change is started
- **THEN** the change is named `request-limit` and the context Input of its main session holds the notes and the comment

#### Scenario: Words of requested changes reach the Shaping agent
- **WHEN** Request changes is stored on a Shaping review with notes, a comment on `rate-limit` and `rate-limit` renamed to `request-limit`, and the effects run
- **THEN** the Shaping's session has one Input holding the notes, the comment and the wanted name

#### Scenario: Name taken during an approval
- **WHEN** a change `rate-limit` is created after a review was read that showed the final name `rate-limit`, and the review is approved
- **THEN** the result is `stale` with reason `names`, and the Shaping is in review

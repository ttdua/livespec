## ADDED Requirements

### Requirement: Withdrawing the gates of a change
The package SHALL export the withdrawal of every open gate request of a change through a caller's unit of work, whatever its kind, phase and iteration and also when it awaits a revision, reading and writing only through that unit and recording `request.withdrawn` per gate on it. Other requests of the change MUST stay as they are.

#### Scenario: Open gate and question
- **WHEN** a change has an open Plan gate and an open question, and a caller's unit withdraws its gates and commits
- **THEN** the gate is withdrawn with the given reason, the unit holds one `request.withdrawn`, and the question is open

#### Scenario: Rolled back with the caller
- **WHEN** the caller's unit throws after the withdrawal
- **THEN** the gate is open

### Requirement: Plan approval port
For the approval of a Plan gate the answer SHALL ask the `PlanApprovals` port, bound to its transaction, to prepare the approval with the gate's change, phase and iteration and the edits of the answer. A refusal SHALL refuse the answer with `gate-conditions-unmet` and the port's code, message and reasons as details. When the answer is accepted, the port SHALL apply the edits at the time of the answer, in the same transaction, and the `answer` Input SHALL hold the lines the port gave, after the choice and before the notes. Request changes and every other kind MUST NOT ask the port.

#### Scenario: Approval with edits
- **WHEN** a Plan gate is approved with an edit of `api` and the note `Good`
- **THEN** the edit is stored with the answer, and the asker received one Input with the choice, the line of the edit and `Good`

#### Scenario: Plan that cannot be built
- **WHEN** a Plan gate is approved while the port refuses with a coverage gap
- **THEN** the result is `gate-conditions-unmet` naming the gap, the gate is open, nothing is stored, and a Request changes succeeds

#### Scenario: Edits roll back with the answer
- **WHEN** storing the answer fails after the edits were applied
- **THEN** neither the answer nor the edits are stored

#### Scenario: Request changes does not ask
- **WHEN** changes are requested on a Plan gate over a recording port
- **THEN** the port received no call

## MODIFIED Requirements

### Requirement: Opening a request
`open` MUST refuse a `shaping-review` with `owned-by-shaping` before anything else: only its Shaping opens it, through `openInUnit`, which accepts it. For every request that is not refused this way the idempotency key SHALL be checked first. A gate request MUST be refused with `gate-already-open` while a gate request of the same kind, change, phase and iteration is open. A Define or Plan gate MUST be refused with `gate-approved` when one of the same kind, change, phase and iteration was approved, because the approval froze what it covers; this is checked in the transaction that stores the request. A valid request SHALL be stored open in round 1 with revision 1 and version 1, its asking session recorded, and SHALL publish `request.opened` with the request id, kind and its change or Shaping id after commit. Opening with an idempotency key already used in the project SHALL return the stored request and publish nothing.

#### Scenario: One gate per phase iteration
- **WHEN** a Define gate is open for change `c1`, `define`, iteration 1 and another Define gate with the same origin is opened
- **THEN** the result is `gate-already-open` with the open request's id; after the first is withdrawn, a new one for iteration 1 opens

#### Scenario: Open publishes the event
- **WHEN** a valid question about change `c1` is opened
- **THEN** it is open in round 1, and one `request.opened` with its id, kind `question` and change `c1` is published

#### Scenario: Same key returns the same request
- **WHEN** the same request is opened twice with the key `k1`
- **THEN** both results carry the same id and one `request.opened` is published

#### Scenario: Define gate after its approval
- **WHEN** the Define gate of `define` iteration 1 is approved and another one is opened for iteration 1 and for iteration 2
- **THEN** the first is refused with `gate-approved` and the second opens

#### Scenario: Second Ship gate
- **WHEN** the Ship gate of `ship` iteration 1 is approved and another one is opened for iteration 1
- **THEN** it is open

#### Scenario: Shaping review is not opened by the service
- **WHEN** a valid Shaping review about Shaping `s-1` is given to `open`, once without a key and once with the key of a stored review
- **THEN** both results are `owned-by-shaping`, nothing is stored and no event is published

#### Scenario: Plan gate after its approval
- **WHEN** the Plan gate of `plan` iteration 1 is approved and another one is opened for iteration 1 and for iteration 2
- **THEN** the first is refused with `gate-approved` and the second opens

### Requirement: Answering a request
Answering SHALL take an option id, optional notes and inline comments, for a Shaping review also the reviewed proposal and for a Plan gate the edits of the plan, and the content version. It MUST be refused, checked in this order, with `invalid-answer` when the option id is missing, an own answer has empty text, the chosen option requires notes and the notes are empty, or a request other than a Shaping review or a Plan gate is given a proposal or edits, `request-closed` when the request is answered or withdrawn, `awaiting-revision` after Request changes until the asker revises it, `unknown-option` for an option id the request does not have, `stale` as above, `open-findings` for a gate as above, `gate-conditions-unmet` when a Define gate is approved while the `DefineGateConditions` port reports that its content can no longer be asked for, or a Plan gate while "Plan approval port" refuses it (with the port's code, message and reasons as details; the gate MUST stay open and the user SHALL still be able to request changes), and `shaping-refused` for a Shaping review (see "Shaping review decides its Shaping"). A recommended option MUST NOT be applied without the user's choice: there is no default answer. A question that allows an own answer SHALL accept the option id `own` with its non-empty text. "Answer later" is not an answer: it records nothing. The answer SHALL record the actor `user`. A successful answer SHALL close the round as answered, store the answer, publish `request.answered` with the request id and option id, store with the answer the outbox effect of one `answer` Input with the choice, the notes and the inline comments for the asker (see "Inputs reach the asker"), except for a Shaping review, whose approval ends the Shaping and its session and MUST store no Input, and clear the request's draft after commit; a refused answer MUST keep the draft.

#### Scenario: Answer moves the request
- **WHEN** the user answers option `a` of an open question with notes
- **THEN** it is answered with `a`, the notes and the actor `user`, `request.answered` with option `a` is published, the asker received one `answer` Input, and the draft of the request is cleared

#### Scenario: Recommended option is never preselected
- **WHEN** a question whose option `a` is recommended is answered without an option id
- **THEN** the result is `invalid-answer` and the request is still open

#### Scenario: A closed request cannot be answered again
- **WHEN** an answered question is answered again
- **THEN** the result is `request-closed`

#### Scenario: Refused answer keeps the draft
- **WHEN** an answer is refused as `stale`
- **THEN** the draft of the request is not cleared

#### Scenario: Own answer only for questions
- **WHEN** the user answers a question that allows an own answer with `own` and text "Use the socket address", and answers a Stuck request with `own`
- **THEN** the question is answered with that text, and the Stuck answer is `unknown-option`

#### Scenario: Option requiring notes needs notes
- **WHEN** the user answers option `skip`, marked `requiresNotes`, without notes, and then with notes "accepted risk"
- **THEN** the first answer is `invalid-answer` and the request stays open, and the second answers it with those notes

#### Scenario: Define gate whose spec became invalid
- **WHEN** an open Define gate is approved with the current content version while the conditions port reports `invalid-docs` with one issue
- **THEN** the result is `gate-conditions-unmet` naming `invalid-docs` and the issue, the gate is still open, no Input is stored, and a Request changes succeeds

#### Scenario: Conditions of other requests
- **WHEN** a question, a Plan gate and a Ship gate are answered with a recording `DefineGateConditions` port
- **THEN** each is answered and the port received no call

#### Scenario: Comments of an approval reach the asker
- **WHEN** an approval of a Define gate is stored with notes `Good` and the comment `Name the limit` on `Per-IP cap`, and the effects run
- **THEN** the asker received one `answer` Input holding the choice, `Good` and `Name the limit` with the label `Per-IP cap`

#### Scenario: Proposal on another kind
- **WHEN** a question is answered with a reviewed proposal
- **THEN** the result is `invalid-answer` and the question is open

### Requirement: An answer is checked where it is stored
An answer SHALL read the request, the current versions of its evidence, the review findings of a Define or Plan gate, the conditions of a Define gate and the plan of a Plan gate in the transaction that stores it; a Request changes SHALL read the request and the versions of its evidence in its own. An edit is therefore either stored before the answer, which is then refused, or after it. A refusal MUST have written nothing. The commands of an agent and of the application keep their checks before the transaction.

#### Scenario: Draft edited while an approval is submitted
- **WHEN** the spec delta a Define gate cites is edited after the user's approval was sent and before it is stored
- **THEN** the result is `stale`, the gate is open in the same round, its draft is kept and no Input is stored

#### Scenario: Draft edited while Request changes is submitted
- **WHEN** the change document a Define gate cites is edited after the user's Request changes was sent and before it is stored
- **THEN** the result is `stale` and the gate does not await a revision

#### Scenario: Finding opened while an approval is submitted
- **WHEN** a review finding of a Plan gate is stored after the user's approval was sent and before it is stored
- **THEN** the result is `open-findings` and the gate is open

#### Scenario: Plan written while an approval is submitted
- **WHEN** the plan a Plan gate cites is written again after the user's approval was sent and before it is stored
- **THEN** the result is `stale`, the gate is open and the new plan is unchanged

### Requirement: Answer units port
The user answers SHALL store every answer and Request changes but those of a Shaping review through the `AnswerUnits` port, which opens the transaction and hands the command the evidence, findings and conditions reads and the `PlanApprovals` port bound to it. A Shaping review uses `ReviewedShapings` instead.

#### Scenario: Checks run in the transaction
- **WHEN** a question, a Define gate and a Plan gate are answered over a recording `AnswerUnits` fake
- **THEN** every evidence, findings and conditions read and the plan approval of the answers happened inside its transaction

### Requirement: Gate and Stuck queries for changes
The service SHALL report a gate approved for a change, phase and iteration only when a gate request with that origin is answered `approve`, and a phase iteration escalated when a Plan gate request with that origin exists in any state. The package SHALL raise the Stuck request of the change-iterations cap inside the caller's transaction (see "Request writes inside a caller's transaction"), idempotently per change and iteration count while the newest one is open or answered `continue`, and as a new request once it was answered `stop` or withdrawn, from the change's origin, the iteration count and the return reason given by the caller, with the ask naming the cap, the reason as why now, the change as evidence, the options `continue` (allows the return) and `stop`, and blocking if not answered. The service SHALL report the newest request of a change and iteration count with its answer: `allowing` (answered `continue`), `not-allowing` (answered `stop` or withdrawn) or `pending` (open), and nothing when there is none. A Stuck request of another cause MUST NOT be reported. A withdrawn Plan gate SHALL still count as escalated for its iteration. It SHALL report, per change of a project, its open blocking requests as `open-request` status reasons with the ask as detail.

#### Scenario: Approval counts only for its iteration
- **WHEN** the Define gate of change `c1` in `define` iteration 1 is approved
- **THEN** the gate is approved for `c1`, `define`, 1 and not for iteration 2

#### Scenario: Stuck raised once
- **WHEN** the Stuck request is raised twice for change `c1` at 4 iterations and then answered `continue`
- **THEN** both raises return the same request id and its answer is `allowing`

#### Scenario: Open blocking request is a status reason
- **WHEN** change `c1` has one open blocking question and change `c2` has one open non-blocking question
- **THEN** the reasons are `open-request` for `c1` only

#### Scenario: Stuck raised again after stop
- **WHEN** the Stuck request of change `c1` at 4 iterations is answered `stop` and raised again with another reason
- **THEN** a second request with that reason is open, and it is the newest of `c1` at 4 iterations with the answer `pending`

#### Scenario: Stuck request of a unit
- **WHEN** a unit of `c1` has a Stuck request answered `continue` and the newest request of `c1` at 4 iterations is read
- **THEN** nothing is reported

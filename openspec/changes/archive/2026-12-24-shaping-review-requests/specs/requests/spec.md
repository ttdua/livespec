## ADDED Requirements

### Requirement: Shaping review decides its Shaping
Answering a `shaping-review` request with `approve` SHALL approve its Shaping, and Request changes on it SHALL request changes on its Shaping with the notes, through the `ReviewedShapings` port, in one transaction with the request's own writes. The port SHALL open that transaction and hand the command a Shaping bound to it, with its current reference version, `approve` and `requestChanges`, each given the Shaping and the request id. The command SHALL read the request and the Shaping's version inside that transaction, compute the content version from them, and check every refusal of "Answering a request" or "Request changes and rounds" before it decides the Shaping. When the Shaping refuses, the whole transaction MUST roll back, the request MUST stay open with its draft kept, no event MUST be published, and the result SHALL be `shaping-refused` with the Shaping's message and details `{ code, details }`: the Shaping's own refusal code and, unchanged, the details of that refusal when it has any. After commit the events recorded by the Shaping SHALL be published before the request's own event.

#### Scenario: Approval decides both
- **WHEN** the user approves a Shaping review with the content version read before
- **THEN** the reviewed Shapings fake recorded one approval naming the Shaping and the request, the request is answered `approve`, and `request.answered` is the last event published

#### Scenario: Refused approval keeps the request open
- **WHEN** the user approves a Shaping review and the fake refuses with `amend-not-allowed` naming change `c-1` after writing
- **THEN** the result is `shaping-refused` with details `{ code: "amend-not-allowed", details: { changeId: "c-1" } }`, nothing the fake wrote remains, the request is open in round 1, its draft is kept, and no event is published

#### Scenario: Refused creation keeps both codes
- **WHEN** the user approves a Shaping review and the fake refuses with `change-refused` whose details are step `create:1` and code `invalid-change`
- **THEN** the result is `shaping-refused` with details `code` `change-refused` and `details` holding `create:1` and `invalid-change`

#### Scenario: Source added before the answer is stale
- **WHEN** the user reads a Shaping review, the Shaping's version rises, and the user approves with the content version read before, while the evidence resolver would still answer the earlier version
- **THEN** the result is `stale`, the fake recorded no approval, and the request is open

#### Scenario: Failed request write undoes the Shaping
- **WHEN** storing the answered request fails after the fake recorded the approval
- **THEN** the answer fails, and neither the approval nor the answer is stored

#### Scenario: Concurrent review answers
- **WHEN** an approval and a Request changes of the same Shaping review are submitted at once with the current content version
- **THEN** exactly one succeeds, the other is `request-closed`, and the fake recorded one decision

### Requirement: Withdrawal inside a caller's transaction
The package SHALL export `withdrawInUnit(deps, unit, id, reason)`, which withdraws an open request through a caller's unit of work, reading and writing only through that unit and recording `request.withdrawn` on it for the caller to publish after commit. For a request that is closed or not stored it SHALL do nothing.

#### Scenario: Withdrawal commits with the caller
- **WHEN** a caller's unit withdraws an open Shaping review with reason `not needed` and commits, and another caller's unit withdraws an open question and then throws
- **THEN** the review is withdrawn with that reason and its unit holds one `request.withdrawn`, and the question is still open

#### Scenario: Closed or unknown request
- **WHEN** a caller's unit withdraws an answered request and an id that is not stored
- **THEN** nothing is written, no event is recorded and no call throws

## MODIFIED Requirements

### Requirement: Required context
Opening a request SHALL require the ask (one non-empty line), why now, at least one evidence reference, the options (each with a unique id, a label, a consequence and an optional `requiresNotes` flag, false by default; at most one marked recommended) and what happens if not answered (whether it blocks, and what "answer later" does). Gate kinds (`shaping-review`, `define-gate`, `plan-gate`, `ship-gate`) MUST NOT take options from the caller: the application SHALL give them the single option `approve`; every other kind MUST have at least one option. A gate request MUST cite at least one evidence reference of a kind other than `change` and `session` (the spec items, units or documents it asks about), so that its content version can go stale. A `shaping-review` request MUST cite exactly one evidence reference, of kind `shaping`, to the Shaping that is its subject. A request with any missing or invalid field MUST be refused with `incomplete-request` listing every missing field at once, storing nothing and publishing nothing.

#### Scenario: A request without evidence is refused
- **WHEN** a question with an ask, why now, two options with consequences and an if-not-answered, but no evidence reference, is opened
- **THEN** the result is `incomplete-request` listing `evidence`, nothing is stored and no event is published

#### Scenario: Every missing field is listed
- **WHEN** a question is opened with an empty ask, one option without a consequence and no if-not-answered
- **THEN** the result is `incomplete-request` listing the ask, the option's consequence and the if-not-answered

#### Scenario: Two recommended options are refused
- **WHEN** a question is opened with two options both marked recommended
- **THEN** the result is `incomplete-request`

#### Scenario: Gate citing only its change is refused
- **WHEN** a Define gate is opened whose only evidence is its change
- **THEN** the result is `incomplete-request` listing `evidence`

#### Scenario: Shaping review cites only its Shaping
- **WHEN** Shaping reviews about Shaping `s-1` are opened that cite `s-1`, that cite Shaping `s-2`, and that cite `s-1` and a document
- **THEN** the first is open, and the other two are `incomplete-request` listing `evidence`

#### Scenario: Gate options come from the application
- **WHEN** a Ship gate request is opened without options
- **THEN** it is stored open with the single option `approve`

#### Scenario: Option requiring notes
- **WHEN** a scope-decision request is opened with option `skip` marked `requiresNotes`
- **THEN** it is stored with that flag, and the other options have it false

### Requirement: Answering a request
Answering SHALL take an option id, optional notes and inline comments, and the content version. It MUST be refused, checked in this order, with `invalid-answer` when the option id is missing, an own answer has empty text, or the chosen option requires notes and the notes are empty, `request-closed` when the request is answered or withdrawn, `awaiting-revision` after Request changes until the asker revises it, `unknown-option` for an option id the request does not have, `stale` as above, `open-findings` for a gate as above, and `shaping-refused` for a Shaping review (see "Shaping review decides its Shaping"). A recommended option MUST NOT be applied without the user's choice: there is no default answer. A question that allows an own answer SHALL accept the option id `own` with its non-empty text. "Answer later" is not an answer: it records nothing. The answer SHALL record the actor `user`. A successful answer SHALL close the round as answered, store the answer, publish `request.answered` with the request id and option id, store with the answer the outbox effect of one `answer` Input with the choice and notes for the asker (see "Inputs reach the asker"), except for a Shaping review, whose approval ends the Shaping and its session and MUST store no Input, and clear the request's draft after commit; a refused answer MUST keep the draft.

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

### Requirement: Request changes and rounds
Request changes SHALL take non-empty notes (`invalid-answer` otherwise), optional inline comments and the content version; it MUST be refused with `request-closed` on an answered or withdrawn request, `awaiting-revision` when the round is already closed, `no-asker` on a request raised by the application (no asking session can revise it) other than a Shaping review, `stale` as above, and `shaping-refused` for a Shaping review. It SHALL close the current round with outcome `changes-requested` and the notes, publish `request.changes-requested` with the request id and round, store with the closed round the outbox effect of one `answer` Input with the notes and comments for the asker (see "Inputs reach the asker"), and clear the request's draft after commit. A Shaping review SHALL be closed by it, in the state `changes-requested` with the time: it MUST NOT await a revision, and the next brief opens a new request. A request in that state is closed: every command of this capability that refuses an answered or withdrawn request, or does nothing for it, MUST treat it the same way. Every other request SHALL stay open and await a revision; while it awaits one it MUST NOT be listed as waiting and MUST NOT be reported as an `open-request` status reason. A revision by the asker SHALL open the next round with the new content and a new revision, publishing `request.revised`. Every round with its content and outcome SHALL remain readable.

#### Scenario: Request changes goes back to the asker
- **WHEN** the user requests changes on a Define gate with notes "Split the scenario"
- **THEN** round 1 is closed as `changes-requested` with those notes, the asker received one Input with them, and an approve before a revision is `awaiting-revision`

#### Scenario: Request changes closes a Shaping review
- **WHEN** the user requests changes on a Shaping review without an asker with notes "Split the cap"
- **THEN** the reviewed Shapings fake recorded one change request with those notes, the request is `changes-requested` with round 1 holding the notes, `request.changes-requested` is published, it is not listed as waiting, and a later approve, Request changes, revision, discussion message and withdrawal are each `request-closed`

#### Scenario: Revision opens the next round
- **WHEN** the asker revises the same gate
- **THEN** it is open in round 2 with revision 2, `request.revised` is published, and the read lists round 1 with its notes

#### Scenario: Request changes needs notes
- **WHEN** the user requests changes with empty notes
- **THEN** the result is `invalid-answer`

### Requirement: Inputs reach the asker
Every Input a command creates SHALL be stored with the command, in the same transaction, as one outbox effect `requests.input`, so that a stop at any moment after the commit still enqueues it. The effect SHALL enqueue the Input for the request's asking session with an idempotency key per request and round or message, and with its effort trigger when it has one, through the `RequestInputs` port; running it again MUST NOT add a second Input. A request without an asking session SHALL send its Inputs to the main session its change has when the effect runs, read through the `MainSessionOf` port; a request about a Shaping without an asking session SHALL send them to the newest session of that Shaping when the effect runs, read through the same port. When the request is gone, there is no session, or the port answers `session-not-found`, the Input SHALL be skipped, a warning logged with ids and a code only, and the effect SHALL be done. Any other failure SHALL fail the effect, so the dispatcher retries it and reports it when the retries run out; its error MUST carry a code only, never the ask, notes or message text. The outcome of the effect MUST NOT change the command's result. A scenario of this capability that observes an Input describes the state after the effects ran.

#### Scenario: Application-raised request reaches the main session
- **WHEN** a Stuck request raised by the application is answered, the change's main session is `s-9`, and the effects run
- **THEN** one `answer` Input with trigger `answer` is enqueued for `s-9`

#### Scenario: Shaping review notes reach the current session
- **WHEN** the user requests changes on a Shaping review without an asker, the Shaping's session is replaced by `sh-2`, and the effects run
- **THEN** one `answer` Input with the notes is enqueued for `sh-2`

#### Scenario: Failed enqueue keeps the answer
- **WHEN** the request inputs fake rejects the next enqueue, the user answers a Ship gate, and the effects run again after the retry delay
- **THEN** the request is answered, the asker received one `answer` Input, and the stored error of the first attempt names a code and no answer text

#### Scenario: Input is committed with the command
- **WHEN** the user answers one question, requests changes on another and sends a discussion message on a third, and no effect has run
- **THEN** each command stored exactly one pending `requests.input` effect and no Input is enqueued; after the effects run, the asker received the three Inputs

#### Scenario: Repeated effect adds no second Input
- **WHEN** the effect of an answer runs, is interrupted before it is marked done, and runs again
- **THEN** the asker received one `answer` Input

#### Scenario: Missing session ends the effect
- **WHEN** a request without an asker and without a main session is answered, another is answered whose asker the port does not know, and the effects run
- **THEN** both effects are done, and one warning per request names its id and a code

#### Scenario: Removed request ends the effect
- **WHEN** an effect runs whose request is no longer stored
- **THEN** it is done, and one warning names the request id and a code

#### Scenario: Failure text stays out of the outbox
- **WHEN** the inputs port, the main session lookup or the request read throws an error whose text holds the answer
- **THEN** the effect fails, and its stored error holds a code and none of that text

#### Scenario: Refused command stores no effect
- **WHEN** an answer is refused as `stale`
- **THEN** no effect is stored

### Requirement: Gate decision milestone
The domain SHALL plan the `answer` Input of an answer on a `define-gate`, `plan-gate` or `ship-gate` request and of a Request changes on any gate request (`shaping-review` included) with the effort trigger `gate` and id `request:<request id>:round:<round>`, the round being the one answered or closed. The trigger MUST NOT change the Input's class, key or text.

#### Scenario: Gate answer carries gate
- **WHEN** the user approves round 2 of a Define gate `r-1`
- **THEN** the asker received one `answer` Input with trigger `gate` `request:r-1:round:2`

#### Scenario: Request changes on a gate carries gate
- **WHEN** the user requests changes on round 1 of a Plan gate `r-2`
- **THEN** the asker received one `answer` Input with trigger `gate` `request:r-2:round:1`

#### Scenario: Each round of a gate is its own milestone
- **WHEN** the user requests changes on round 1 of a Ship gate `r-5`, the asker revises it, and the user approves round 2
- **THEN** the asker received two `answer` Inputs with triggers `gate` `request:r-5:round:1` and `gate` `request:r-5:round:2`

#### Scenario: Shaping review answer carries gate
- **WHEN** the user requests changes on Shaping review `r-6`, whose Shaping's session is `sh-1`, and approves Shaping review `r-7`, whose Shaping's session is `sh-2`
- **THEN** `sh-1` received one `answer` Input with trigger `gate` `request:r-6:round:1`, and `sh-2` received none

### Requirement: Gates are not opened inside a caller's transaction
A gate needs the evidence and review findings checks, which cannot run inside a transaction. A Shaping review has no review findings and cites only the Shaping its caller writes in that transaction, so `openInUnit` SHALL accept it. `openInUnit` MUST reject every other gate kind by throwing, so that the caller's transaction rolls back.

#### Scenario: Gate kinds are rejected
- **WHEN** a caller's unit opens a Define gate with `openInUnit`
- **THEN** the call throws and nothing of the caller's unit is stored

#### Scenario: Shaping review opens inside a unit
- **WHEN** a caller's unit opens a Shaping review citing its Shaping with `openInUnit` and commits
- **THEN** it is open in round 1 with the single option `approve`, and the unit holds one `request.opened` naming the Shaping

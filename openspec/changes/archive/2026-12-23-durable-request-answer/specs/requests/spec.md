## MODIFIED Requirements

### Requirement: Answering a request
Answering SHALL take an option id, optional notes and inline comments, and the content version. It MUST be refused, checked in this order, with `invalid-answer` when the option id is missing, an own answer has empty text, or the chosen option requires notes and the notes are empty, `request-closed` when the request is answered or withdrawn, `awaiting-revision` after Request changes until the asker revises it, `unknown-option` for an option id the request does not have, `stale` as above, and `open-findings` for a gate as above. A recommended option MUST NOT be applied without the user's choice: there is no default answer. A question that allows an own answer SHALL accept the option id `own` with its non-empty text. "Answer later" is not an answer: it records nothing. The answer SHALL record the actor `user`. A successful answer SHALL close the round as answered, store the answer, publish `request.answered` with the request id and option id, store with the answer the outbox effect of one `answer` Input with the choice and notes for the asker (see "Inputs reach the asker"), and clear the request's draft after commit; a refused answer MUST keep the draft.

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
Request changes SHALL take non-empty notes (`invalid-answer` otherwise), optional inline comments and the content version; it MUST be refused with `request-closed` on an answered or withdrawn request, `awaiting-revision` when the round is already closed, `no-asker` on a request raised by the application (no asking session can revise it), and `stale` as above. It SHALL close the current round with outcome `changes-requested` and the notes, publish `request.changes-requested` with the request id and round, store with the closed round the outbox effect of one `answer` Input with the notes and comments for the asker (see "Inputs reach the asker"), and clear the request's draft after commit. The request SHALL stay open and await a revision; while it awaits one it MUST NOT be listed as waiting and MUST NOT be reported as an `open-request` status reason. A revision by the asker SHALL open the next round with the new content and a new revision, publishing `request.revised`. Every round with its content and outcome SHALL remain readable.

#### Scenario: Request changes goes back to the asker
- **WHEN** the user requests changes on a Define gate with notes "Split the scenario"
- **THEN** round 1 is closed as `changes-requested` with those notes, the asker received one Input with them, and an approve before a revision is `awaiting-revision`

#### Scenario: Revision opens the next round
- **WHEN** the asker revises the same gate
- **THEN** it is open in round 2 with revision 2, `request.revised` is published, and the read lists round 1 with its notes

#### Scenario: Request changes needs notes
- **WHEN** the user requests changes with empty notes
- **THEN** the result is `invalid-answer`

### Requirement: Discussion does not answer
The user SHALL be able to send a discussion message on an open request; it SHALL be stored in the request's thread together with the outbox effect of one `instruction` Input for the asker (see "Inputs reach the asker"). The asking session SHALL be able to reply, stored in the thread; a reply from another session MUST be refused with `not-the-asker`. Discussion MUST NOT change the request's state, round or revision, and discussing an answered or withdrawn request MUST be refused with `request-closed`.

#### Scenario: Discuss keeps the request open
- **WHEN** the user asks "why not use the socket address?" on an open question and the asker replies
- **THEN** the thread has both messages in order, the asker received one Input, and the request is open in the same round and revision

### Requirement: Inputs reach the asker
Every Input a command creates SHALL be stored with the command, in the same transaction, as one outbox effect `requests.input`, so that a stop at any moment after the commit still enqueues it. The effect SHALL enqueue the Input for the request's asking session with an idempotency key per request and round or message, and with its effort trigger when it has one, through the `RequestInputs` port; running it again MUST NOT add a second Input. A request without an asking session SHALL send its Inputs to the main session its change has when the effect runs, read through the `MainSessionOf` port. When the request is gone, there is no session, or the port answers `session-not-found`, the Input SHALL be skipped, a warning logged with ids and a code only, and the effect SHALL be done. Any other failure SHALL fail the effect, so the dispatcher retries it and reports it when the retries run out; its error MUST carry a code only, never the ask, notes or message text. The outcome of the effect MUST NOT change the command's result. A scenario of this capability that observes an Input describes the state after the effects ran.

#### Scenario: Application-raised request reaches the main session
- **WHEN** a Stuck request raised by the application is answered, the change's main session is `s-9`, and the effects run
- **THEN** one `answer` Input with trigger `answer` is enqueued for `s-9`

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

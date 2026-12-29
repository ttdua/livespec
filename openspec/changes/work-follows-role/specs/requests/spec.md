## MODIFIED Requirements

### Requirement: Revising a request
The asking session SHALL be the session that holds, when the call is decided, the role of the session that asked (see `session-pool` "Role holder"); the request keeps the id of the session that asked. The asking session or the application SHALL be able to revise an open request's content; a revision from another session, one that was replaced included, MUST be refused with `not-the-asker`; the new content MUST pass the same required context, evidence and gate findings checks as opening. A revision of a round that is still open SHALL replace its content and raise the revision; revising an answered or withdrawn request MUST be refused with `request-closed`. Every revision SHALL publish `request.revised` with the request id, round and revision.

#### Scenario: Revision of an open round
- **WHEN** the asker revises the ask of an open question in round 1
- **THEN** it is still round 1 with revision 2 and the new ask

#### Scenario: Successor revises
- **WHEN** session `s-1` asked a question, was replaced by `s-2`, and `s-2` revises it
- **THEN** the request holds the new content with revision 2

#### Scenario: Unrelated session is refused
- **WHEN** another session of the same change, or the replaced `s-1`, revises the question
- **THEN** each result is `not-the-asker` and nothing changes

### Requirement: Discussion does not answer
The user SHALL be able to send a discussion message on an open request; it SHALL be stored in the request's thread together with the outbox effect of one `instruction` Input for the asker (see "Inputs reach the asker"). The asking session (see "Revising a request") SHALL be able to reply, stored in the thread; a reply from another session MUST be refused with `not-the-asker`. Every stored message SHALL publish `request.message-posted` with the request id and its author (`user` or `agent`) after commit; a refused one MUST publish nothing. Discussion MUST NOT change the request's state, round or revision, and discussing an answered or withdrawn request MUST be refused with `request-closed`.

#### Scenario: Discuss keeps the request open
- **WHEN** the discussion message "why not use the socket address?" is sent on an open question and the asker replies
- **THEN** the thread has both messages in order, the asker received one Input, one `request.message-posted` was published per message, with author `user` and then `agent`, and the request is open in the same round and revision

#### Scenario: Refused message publishes nothing
- **WHEN** a discussion message and a reply are sent on an answered question
- **THEN** each result is `request-closed`, and no `request.message-posted` is published

#### Scenario: Successor replies
- **WHEN** the asker `s-1` was replaced by `s-2`, and `s-2` and then `s-1` reply
- **THEN** the thread holds the reply of `s-2`, and the reply of `s-1` is refused with `not-the-asker`

### Requirement: Inputs reach the asker
Every Input a command creates SHALL be stored with the command, in the same transaction, as one outbox effect `requests.input`, so that a stop at any moment after the commit still enqueues it. The effect SHALL enqueue the Input for the asking session the request has when the effect runs (see "Revising a request") with an idempotency key per request and round or message, and with its effort trigger when it has one, through the `RequestInputs` port; running it again MUST NOT add a second Input. A request without an asking session SHALL send its Inputs to the main session its change has when the effect runs, read through the `MainSessionOf` port; a request about a Shaping without an asking session SHALL send them to the newest session of that Shaping when the effect runs, read through the same port, also when that session has ended. For a request without an asking session, a closed change or Shaping has no session. When the request is gone, there is no session, or the port answers `session-not-found`, the Input SHALL be skipped, a warning logged with ids and a code only, and the effect SHALL be done. Any other failure SHALL fail the effect, so the dispatcher retries it and reports it when the retries run out; its error MUST carry a code only, never the ask, notes or message text. The outcome of the effect MUST NOT change the command's result. A scenario of this capability that observes an Input describes the state after the effects ran.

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

#### Scenario: Answer reaches the successor
- **WHEN** session `s-1` asked a question, was replaced by `s-2`, the user answers and the effects run
- **THEN** `s-2` received one `answer` Input and `s-1` none

#### Scenario: Asker replaced while the answer is on its way
- **WHEN** the user answers, the asker `s-1` is replaced by `s-2` before the effect runs, and the effect runs twice
- **THEN** `s-2` received the `answer` Input once, with its effort trigger

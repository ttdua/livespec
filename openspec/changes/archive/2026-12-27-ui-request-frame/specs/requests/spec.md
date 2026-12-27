## MODIFIED Requirements

### Requirement: Discussion does not answer
The user SHALL be able to send a discussion message on an open request; it SHALL be stored in the request's thread together with the outbox effect of one `instruction` Input for the asker (see "Inputs reach the asker"). The asking session SHALL be able to reply, stored in the thread; a reply from another session MUST be refused with `not-the-asker`. Every stored message SHALL publish `request.message-posted` with the request id and its author (`user` or `agent`) after commit; a refused one MUST publish nothing. Discussion MUST NOT change the request's state, round or revision, and discussing an answered or withdrawn request MUST be refused with `request-closed`.

#### Scenario: Discuss keeps the request open
- **WHEN** the discussion message "why not use the socket address?" is sent on an open question and the asker replies
- **THEN** the thread has both messages in order, the asker received one Input, one `request.message-posted` was published per message, with author `user` and then `agent`, and the request is open in the same round and revision

#### Scenario: Refused message publishes nothing
- **WHEN** a discussion message and a reply are sent on an answered question
- **THEN** each result is `request-closed`, and no `request.message-posted` is published

### Requirement: Request reference items
The package SHALL provide an item source of kind `request` for the reference index that handles every request event that changes the request (all but `request.message-posted`) and indexes the request with its version, the ask as title, the why now and option labels as text, its state, and the open flag set while it is open.

#### Scenario: Answered request is indexed closed
- **WHEN** a question is opened and answered with the item source attached
- **THEN** the index has the request with its latest version, the ask as title and the open flag false

#### Scenario: Message leaves the index alone
- **WHEN** a discussion message is stored on an indexed question
- **THEN** the index entry of the question is unchanged

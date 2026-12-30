## ADDED Requirements

### Requirement: Gate state read
The service SHALL report the gate of a change, phase and iteration as `none`, `waiting`, `awaiting-revision` or `approved`, with the request id for every state but `none`: `approved` when one with that origin was answered `approve`, else the state of the open one. A withdrawn gate SHALL count as `none`. The package SHALL export the approval read for a caller's unit of work, reading only through that unit.

#### Scenario: State through a gate's life
- **WHEN** a Define gate is opened, the user requests changes, the asker revises it and the user approves
- **THEN** its state reads `waiting`, `awaiting-revision`, `waiting` and `approved`, each with the same request id

#### Scenario: Withdrawn gate
- **WHEN** the only gate of `define` iteration 1 is withdrawn
- **THEN** its state is `none`

#### Scenario: Approval read in a unit
- **WHEN** a caller's unit reads the approval of an approved gate and of another iteration
- **THEN** it reads true and false

## MODIFIED Requirements

### Requirement: Opening a request
The idempotency key SHALL be checked first. A gate request MUST be refused with `gate-already-open` while a gate request of the same kind, change, phase and iteration is open. A Define gate MUST be refused with `gate-approved` when one of the same change, phase and iteration was approved, because the approval froze what it covers; this is checked in the transaction that stores the request. A valid request SHALL be stored open in round 1 with revision 1 and version 1, its asking session recorded, and SHALL publish `request.opened` with the request id, kind and its change or Shaping id after commit. Opening with an idempotency key already used in the project SHALL return the stored request and publish nothing.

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

### Requirement: Discussion does not answer
The user SHALL be able to send a discussion message on an open request; it SHALL be stored in the request's thread together with the outbox effect of one `instruction` Input (see "Inputs reach the asker") whose text holds the message first and then names the request's id and ask, so that its reader knows which request is meant; the thread SHALL hold the message alone. The session that this Input reaches when the reply is decided SHALL be able to reply, stored in the thread: the asking session (see "Revising a request"), or for a request without one the session of its change or Shaping. A reply from another session MUST be refused with `not-the-asker`. Every stored message SHALL publish `request.message-posted` with the request id and its author (`user` or `agent`) after commit; a refused one MUST publish nothing. Discussion MUST NOT change the request's state, round or revision, and discussing an answered or withdrawn request MUST be refused with `request-closed`.

#### Scenario: Discuss keeps the request open
- **WHEN** the discussion message "why not use the socket address?" is sent on an open question and the asker replies
- **THEN** the thread has both messages in order, the asker received one Input, one `request.message-posted` was published per message, with author `user` and then `agent`, and the request is open in the same round and revision

#### Scenario: Refused message publishes nothing
- **WHEN** a discussion message and a reply are sent on an answered question
- **THEN** each result is `request-closed`, and no `request.message-posted` is published

#### Scenario: Successor replies
- **WHEN** the asker `s-1` was replaced by `s-2`, and `s-2` and then `s-1` reply
- **THEN** the thread holds the reply of `s-2`, and the reply of `s-1` is refused with `not-the-asker`

#### Scenario: Discussion Input names its request
- **WHEN** the user sends `why not?` on question `r-1` with ask `Which address counts?`
- **THEN** the asker's Input holds `r-1`, `Which address counts?` and `why not?`, and the thread holds `why not?`

#### Scenario: Reply on a Shaping review
- **WHEN** the user discusses a Shaping review, which has no asker, and the Shaping's session and then a session of another Shaping reply
- **THEN** the thread holds the first reply, and the second is refused with `not-the-asker`

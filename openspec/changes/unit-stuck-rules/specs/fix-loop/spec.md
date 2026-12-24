## MODIFIED Requirements

### Requirement: Messages to the main agent
When a build ends or halts, the change's current main session SHALL receive exactly one Input naming the unit, the round and the outcome or reason: a `signal` for an end or a halt, and for a stop a `notice`, except `session-closed`, which is a `signal`. A halt with `dirty-worktree` SHALL name the worktree that has uncommitted changes and say that they have to be committed or discarded before the next dispatch. A `green` message SHALL name the open findings of the unit and MUST NOT say that a Stuck request was raised, because a green finish raises none; a `stuck` message SHALL say that one was raised. The Input SHALL be stored through the outbox under a key unique to that end, and SHALL be enqueued through the session pool so that a `signal` wakes an idle session. Without a main session nothing SHALL be enqueued and the change id is logged.

#### Scenario: Idle main agent is woken once
- **WHEN** a build ends `green` while the main session is idle, and the message effect runs twice
- **THEN** the main session holds one `signal` for it and starts a turn

#### Scenario: Uncommitted work of a stopped implementer
- **WHEN** an amendment stops an implementer that left uncommitted files, and the unit is dispatched again
- **THEN** the build is halted with `dirty-worktree`, the files are untouched, and the message names the unit's worktree path; after they are committed or discarded, a dispatch starts the round

#### Scenario: Replaced main session
- **WHEN** the main session was replaced after the dispatch and the build then ends
- **THEN** the new main session receives the message

#### Scenario: Green last round with an open finding
- **WHEN** the last round of the budget ends `green` while the finding it fixed is still open
- **THEN** the message names the finding as still to be closed and mentions no Stuck request

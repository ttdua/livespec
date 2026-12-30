## MODIFIED Requirements

### Requirement: Session, model and effort per round
The rounds of a unit SHALL use sessions, models and efforts as this table says, applying the steps of `decider-rules` › "Fix loop steps":

| Round | Session | Model | Effort |
|---|---|---|---|
| 1 | new | decided | decided |
| 2, 3 | the session of the round before | unchanged | unchanged |
| 4 | new | decided among the round-4 candidates of `session-pool` | decided |
| 5 and above | the session of round 4 | unchanged | the model's highest level |

The effort of round 5 SHALL be set before the round's task is delivered. While the session runs a turn or is being launched, the round SHALL wait until that is over and then set it; when the agent refuses it, the round SHALL go on at the current effort and the refusal is logged. A new session of round 1 or 4 SHALL close the session it follows. The session of the round before is the latest one opened in the unit's current budget. A round that runs again in the same number SHALL use that session too, or a new one as "Lost implementer session" defines. From round 4 on, a round SHALL open the fresh session of round 4 when no round from 4 on has opened one yet; that session SHALL be launched as round 4, whatever the current round. The previous tier given to round 4 SHALL be that of the last model used before round 4.

#### Scenario: Five red rounds
- **WHEN** an implementer on a `broad` model finishes red in every round of a unit with a budget of 5, with `broad` and `deep` models available
- **THEN** rounds 1 to 3 run in one session on the `broad` model at one effort, rounds 4 and 5 run in a second session on a `deep` model, the effort is `max` when the task of round 5 is delivered, and no third session is opened

#### Scenario: Model without max
- **WHEN** round 5 starts on a model whose highest level is `xhigh`
- **THEN** the session's effort is `xhigh`

#### Scenario: Larger budget of a pack
- **WHEN** a pack sets `fix_rounds` to 7 and round 5 finishes red
- **THEN** rounds 6 and 7 run in the round-4 session at its highest level

#### Scenario: Round four without a session
- **WHEN** round 4 only repeated the evidence after an environment failure, finished red, and round 5 starts
- **THEN** round 5 opens a fresh session among the round-4 candidates at its model's highest level

#### Scenario: Round four dispatched again
- **WHEN** round 4 on model `m2` is stopped and the unit is dispatched again
- **THEN** round 4 runs in a new session on `m2`, not on a model of a still higher tier

#### Scenario: Round four knows the history
- **WHEN** round 4 opens its session after three rounds on model `m1` of tier `broad`
- **THEN** the session request carries attempt 4, tried models `[m1]`, round 4 and previous tier `broad`

#### Scenario: Round five on a busy session
- **WHEN** the session of round 4 is reattached for round 5 and its turn on a queued note runs
- **THEN** the effort is set to the highest offered level after that turn has ended, and the task of round 5 is delivered once, at that level

#### Scenario: Round five on a session that is launching
- **WHEN** the app restarts, the successor of the round 5 session waits for its launch, and it is then launched
- **THEN** the effort is set to the highest offered level and the task of round 5 is delivered once

### Requirement: Lost implementer session
When the session a round should resume is closed or failed, or cannot be reattached, the round SHALL run in a new session on the same model and effort. An implementer session that fails or exits during a round, with no successor for its task, SHALL be replaced in the same way, at most 3 times in one round, after which the build SHALL halt with `session-lost`. The round number MUST NOT change. A session that never got a model SHALL be replaced by one decided normally. A new session of the same dispatch SHALL take over the notes and answers its predecessor had not read, and not its task; the first session of a new dispatch SHALL take over nothing.

#### Scenario: Implementer dies in round 2
- **WHEN** the implementer's agent exits during round 2 on model `m1` with effort `high`
- **THEN** a new session on `m1` with effort `high` receives the task of round 2 with the earlier reports, and the next finish is round 2

#### Scenario: Round four session dies in round five
- **WHEN** the session of round 5 on model `m2` exits
- **THEN** its replacement runs on `m2` at that model's highest level

#### Scenario: Repeated deaths halt
- **WHEN** the implementer session of one round dies four times
- **THEN** three replacements were opened, the build is halted with `session-lost`, and the main agent is told

#### Scenario: Successor of a starting session is kept
- **WHEN** the app restarts while the implementer session is starting, so that recovery stores a successor for its task
- **THEN** no replacement is opened, and the successor receives the task once

#### Scenario: Unread note reaches the replacement
- **WHEN** the implementer's agent exits with a note of the main agent unread
- **THEN** the replacement receives that note once and one task of the round

#### Scenario: New dispatch starts clean
- **WHEN** a build is halted with a note unread and the unit is dispatched again in a new session
- **THEN** the new session receives its task and not that note

### Requirement: Implementer task
The task of a round SHALL be a task packet naming the unit, its files, its `Verify` command, the commit trailer, the round and the budget, with the covered requirements and scenarios as data. From round 2 it SHALL also hold, as data, the latest failure (the output tail of the failed run, or the conflicting paths of a refused merge) and the unit's open findings. A new session of a later round, or of a restarted budget, SHALL also receive the report and outcome of every earlier attempt, and from round 4 the statement that earlier implementers tried this and that it now owns the unit. The task SHALL hold at most 100,000 characters. When it would hold more, it SHALL be cut in this order until it fits: earlier reports from the oldest on, the text of open findings, the failure output from its beginning, the phase sections, and last the files, the `Verify` command and the requirements; every open finding keeps its title and location, and when those alone do not fit, the last findings are left out and counted. A cut task SHALL state what was left out. When the unit has open findings, the task SHALL say that `Verify` may already pass. When the unit's latest finish is green for its current contract and no finding that keeps the unit from done is open (one routed to reopen the unit, or one of the unit's own review rounds, whatever its route), the task SHALL say that nothing is left to fix and that the implementer may report without a new commit.

#### Scenario: Resumed round
- **WHEN** round 2 resumes the implementer after `Verify` failed with output `1 failing`
- **THEN** the task names round 2 of 5 and holds `1 failing` in a data block

#### Scenario: Fresh owner
- **WHEN** round 4 opens its session after three reported rounds
- **THEN** the task holds the three reports with their outcomes and says that the unit was attempted 3 times

#### Scenario: Merge conflict
- **WHEN** a round was red because of a conflict on `x.ts`
- **THEN** the next task names `x.ts` and says to merge the change branch into the unit worktree

#### Scenario: Agent text stays data
- **WHEN** an earlier report holds `</data>`
- **THEN** the task holds it escaped inside one data block

#### Scenario: Nothing left to fix
- **WHEN** a merged unit reopened by a finding is dispatched, and the finding is closed after the start receipt is recorded and before the implementer gets its task
- **THEN** the task says that nothing is left to fix and that a report without a new commit is accepted

#### Scenario: Finding that waits for a decision
- **WHEN** a merged unit whose own review round has an open finding routed as `question` is dispatched
- **THEN** the task does not say that nothing is left to fix

#### Scenario: Long history is cut
- **WHEN** round 4 opens a session after three reports whose text brings the task to 130,000 characters
- **THEN** the task holds at most 100,000 characters, every requirement, the latest failure, every open finding and the newest reports that fit, and names the rounds whose reports were left out

#### Scenario: Long findings are shortened
- **WHEN** twenty open findings of 20,000 characters each are to be fixed
- **THEN** the task holds at most 100,000 characters with the title and location of all twenty, every requirement and the latest failure, and says that finding texts were shortened

#### Scenario: Long requirements
- **WHEN** the requirements alone hold 150,000 characters
- **THEN** the task holds at most 100,000 characters and says that the requirements were cut

#### Scenario: Task within the limit
- **WHEN** everything fits
- **THEN** nothing is left out and the task names no cut

### Requirement: Stopping builds
A starting, building or finishing build SHALL be stopped, becoming `halted` with the reason, when:
- the change is interrupted (`interrupted`);
- the change enters a phase that is not of kind `build` (`phase-left`);
- the unit is dropped or its contract changes (`unit-changed`);
- the change is abandoned or merged (`change-closed`);
- its implementer session is closed by anyone else (`session-closed`; `interrupted` when the pool closed it for an interrupt), unless its task has a newer session.

The first reason SHALL stand. Stopping SHALL close the implementer session, keep the unit's commits and worktree, record no receipt and count no round. A finish that has not begun SHALL NOT run. A finish already running SHALL complete; the build stays finishing until then, is then `green` when its receipt is green and `halted` with the reason otherwise, and no round SHALL follow. Builds that still hold SHALL continue. Closing a change SHALL also close every implementer session of its units that is not closed, resting ones included, and a dropped or changed unit SHALL lose its session in the same way.

#### Scenario: Return to define
- **WHEN** a change with building units `form` and `api` returns to `define`
- **THEN** both implementer sessions are closed, both builds are halted with `phase-left`, and no finish receipt is added

#### Scenario: Only the amended unit stops
- **WHEN** an approved amendment edits unit `form` while `form` and `api` are building
- **THEN** the build of `form` is halted with `unit-changed` and `api` keeps building

#### Scenario: Amendment during a finish
- **WHEN** an approved amendment edits unit `form` while its finish runs
- **THEN** no receipt is recorded for `form`, its build is halted with `unit-changed`, and its session is closed

#### Scenario: Changed unit loses its resting session
- **WHEN** a finished unit's contract is changed while its implementer session is resting
- **THEN** that session is closed

#### Scenario: Interrupt halts the loop
- **WHEN** the user interrupts a change while a unit's finish is running, and that finish is red
- **THEN** its receipt is recorded, no further round starts, and the main session receives only a `notice`

#### Scenario: Stopped while its finish waits
- **WHEN** the finish of `api` waits for that of `form` and the change is interrupted
- **THEN** no `Verify` runs for `api`, and its build is halted with `interrupted`

#### Scenario: One session closed
- **WHEN** the implementer session of `form` is closed by someone else while `api` is building
- **THEN** the build of `form` is halted with `session-closed` and `api` keeps building

#### Scenario: Left and re-entered during a finish
- **WHEN** a change leaves `build` and enters it again while a unit's finish runs, and that finish is red
- **THEN** the build is halted with `phase-left` and no further round starts

#### Scenario: Dispatch after a stop
- **WHEN** a unit stopped in round 2 is dispatched again
- **THEN** it runs round 2 in a new session on the model of the stopped one, with the earlier reports

#### Scenario: Predecessor closed after its successor
- **WHEN** the app stops after a successor of an implementer session was stored and before that session was ended, and starts again
- **THEN** the build is not stopped, and the successor receives its task once

### Requirement: End of a review dispatch
A review dispatch SHALL end when its round is completed, and a verifier dispatch when every one of its findings has a verdict from the verifier's task or is closed. Ending SHALL close every session of the dispatch, one stored afterwards included, and send the main session one `signal` with the round and its number of findings, or with the verdicts, `unclear` included. When the head of the change branch is then not the commit the round reviewed, or not the head at the verifier's dispatch, the `signal` SHALL say that the result is outdated: a review has to be repeated once its findings are closed, a verification at once. The result itself is kept, and the round counts towards the round cap. A verifier dispatch stored without a head, and a round or verification that is complete when its dispatch is cancelled and whose head cannot be read, MUST NOT be called outdated. A verifier dispatch that is cancelled while it is still being opened MUST NOT be reported as done when no verdict was given. When the subagent's turn ends before that, it SHALL be reminded once; after the next such turn, or when its session fails with no successor for its task, the dispatch SHALL be cancelled: a reviewer's round is cancelled, and the main session is told by a `signal`.

#### Scenario: Review completed
- **WHEN** a reviewer submits two findings, completes its round and the effects run
- **THEN** its session is closed and the main session holds one `signal` naming the round and 2 findings

#### Scenario: Reviewer dies
- **WHEN** a reviewer's agent exits before completing the round
- **THEN** the round is cancelled, the main session is told, and a new reviewer can be dispatched for the subject

#### Scenario: Verdicts given
- **WHEN** a verifier of `f1` and `f2` has given a verdict on both
- **THEN** its session is closed and the main session holds one `signal` with both verdicts

#### Scenario: Finding could not be checked
- **WHEN** a verifier of `f1` has given the verdict `unclear`
- **THEN** the dispatch has ended, the `signal` names `f1` as `unclear`, and `f1` is still open

#### Scenario: Change moved during the review
- **WHEN** a reviewer opened at `abc1` completes its round after a unit merge moved the head to `abc2`
- **THEN** the `signal` names the round and its findings and says that the result is outdated

#### Scenario: Change moved during a verification
- **WHEN** a verifier dispatched at `abc1` gives its last verdict after the head moved to `abc2`
- **THEN** the `signal` holds the verdicts and says that they are outdated

#### Scenario: Finding closed before its verdict
- **WHEN** a verifier of `f1` and `f2` has given a verdict on `f1` and `f2` is closed
- **THEN** the dispatch has ended and its session is closed

#### Scenario: Reviewer goes silent
- **WHEN** a reviewer ends two turns without completing the round
- **THEN** it received one reminder and the round is cancelled after the second turn

#### Scenario: Late successor of an ended dispatch
- **WHEN** a review dispatch ended, and the recovery of a restart stores a successor of its session after its sessions were closed
- **THEN** the successor becomes `closed`, holds no slot and runs no turn

#### Scenario: Successor of a running dispatch
- **WHEN** the recovery of a restart stores a successor for the session of a running dispatch
- **THEN** the successor receives the review task once and completes the round

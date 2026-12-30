# fix-loop Specification

## Purpose
TBD

## Requirements

### Requirement: Fix loop package
The workspace SHALL contain `@livespec/fix-loop` at `packages/fix-loop`, owning the builds, attempts and review dispatches in its own tables, added by the migration module `fixloop`. Its domain modules MUST import only `@livespec/contracts`, `@livespec/decider` and relative paths, and MUST perform no I/O, clock or randomness calls. It SHALL reach units, reviews, sessions, changes, docs and git only through its own ports, each with an in-memory fake in `@livespec/fix-loop/fakes`.

#### Scenario: Domain stays pure
- **WHEN** the repository guard scans `packages/fix-loop/src/domain/`
- **THEN** it finds no other import and no use of `Date.now()`, `new Date()`, `Math.random()`, `crypto.`, `Bun.` or `process.`

#### Scenario: Migrations create the tables
- **WHEN** a new test store is migrated with the `fixloop` module
- **THEN** the build, attempt and review dispatch tables exist

### Requirement: Round number
A round SHALL be one finish receipt of the unit, and the current round SHALL be the finish receipts of the unit's current budget plus one, read from the units service. The fix loop MUST NOT keep a round counter of its own.

#### Scenario: Round follows the receipts
- **WHEN** a unit has two red finish receipts in its budget and is dispatched
- **THEN** it runs round 3, and its finish publishes `unit.attempt-finished` with round 3

#### Scenario: Budget restart
- **WHEN** a unit's Stuck request was answered `continue` and the unit is dispatched
- **THEN** it runs round 1

### Requirement: Dispatching a unit
Dispatching SHALL take a change and a unit and return the unit id and its round once the build is stored, without waiting for `Verify` or an agent. It MUST be refused, checked in this order, with `change-not-active`, `change-paused`, `wrong-phase` (the phase is not of kind `build`), `unit-not-found`, `unit-dropped`, `inline-unit` (the unit's build mode is `inline`), `build-active` (its build is starting, building or finishing, a stopped build whose finish still runs included), `unit-done`, `unit-stuck` or `unit-blocked` (a dependency is not done). A refusal with `unit-stuck` SHALL go through the units service's start, so a missing Stuck request is raised.

#### Scenario: Unit dispatched
- **WHEN** ready unit `form` with build mode `subagent` is dispatched in `build`
- **THEN** the answer holds `form` and round 1 before any `Verify` run ends, and then a start receipt is recorded and one implementer session is open in the worktree of `form`

#### Scenario: Refusals store nothing
- **WHEN** an inline unit, a unit whose build is active, a done unit and a unit with an unfinished dependency are dispatched
- **THEN** the results are `inline-unit`, `build-active`, `unit-done` and `unit-blocked`, and no session is opened

#### Scenario: Stuck unit raises its request
- **WHEN** a stuck unit without a Stuck request is dispatched
- **THEN** the result is `unit-stuck` and one Stuck request exists for it

#### Scenario: Reopened unit
- **WHEN** unit `form` finished round 1 green, a finding on it is open and the change is in `build`, and `form` is dispatched
- **THEN** it runs round 2

### Requirement: Starting a round
A round SHALL begin with the unit's start receipt, unless the unit is already `running`, then open or resume the implementer, then give it the task. A refused start receipt SHALL halt the build with the refusal's code, except `cancelled`, which SHALL leave the build starting. When the unit's latest finish was made for its current contract, merged its head, and only its run in the change worktree could not run, the round SHALL go from the start receipt straight to the finish, without an implementer. While the change is paused nothing SHALL be started; the build SHALL continue when the change is resumed.

#### Scenario: Green before any work
- **WHEN** a unit's `Verify` is green at its first start
- **THEN** the build is halted with `green-at-start`, no session is opened, and the main agent is told

#### Scenario: Environment repaired
- **WHEN** a build halted with `verify-cannot-run` after its merge, the environment is repaired and the unit is dispatched again
- **THEN** a green receipt is recorded and no session received a task

#### Scenario: Contract changed after the start receipt
- **WHEN** a unit has a start receipt of an earlier contract and is dispatched
- **THEN** a new start receipt is recorded before the implementer gets its task

#### Scenario: Stopped during the start receipt
- **WHEN** the change is interrupted while the start receipt's `Verify` runs
- **THEN** no session is opened and the build is halted with `interrupted`

#### Scenario: Paused between rounds
- **WHEN** round 2 finishes red while the change is paused, and the change is then resumed
- **THEN** no session receives a task before the resume, and round 3 starts after it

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

### Requirement: Implementer launch facts
A new implementer session SHALL be opened with a work brief of kind `implementer` (the unit's name as title, its covered requirements as description, its scenarios as acceptance, its files and, from round 2, the latest failure or findings), and with the unit's difficulty, tags, files and round (round 4 for the fresh session of round 4, also when it is opened later).

#### Scenario: Brief of a retry
- **WHEN** a new session is opened for round 4 of a unit of difficulty `high`
- **THEN** its request holds round 4, difficulty `high`, the unit's files and a brief whose `lastFailure` holds the failed output

### Requirement: Unit report
Submitting a report SHALL take the implementer's task id and `{ notes, discoveries, testsRun }` (`notes` 1 to 4000 characters, the lists 0 to 20 items of 1 to 1000 characters) and store it with the attempt. It MUST be refused with `build-not-found` for an unknown task, `round-not-open` when the build is not building in that task, `invalid-report` naming the paths, and `dirty-worktree` when the unit worktree has uncommitted changes. A second report before the finish SHALL replace the first. A resumed session SHALL keep using the task id it was opened with. The finish SHALL run only when the implementer's turn has ended and no Input waits for its session.

#### Scenario: Report leads to the finish
- **WHEN** the implementer submits a valid report and its turn ends
- **THEN** the finish runs once, after the turn end, and its receipt names the implementer session

#### Scenario: Note waiting at the turn end
- **WHEN** a reported implementer's turn ends while a note is queued for it
- **THEN** the note starts another turn and the finish runs after that turn

#### Scenario: Dirty worktree is refused at once
- **WHEN** a report is submitted while the unit worktree has an uncommitted file
- **THEN** the result is `dirty-worktree`, nothing is stored and no finish runs

#### Scenario: Late report
- **WHEN** a report is submitted for a session the loop no longer uses
- **THEN** the result is `round-not-open`

### Requirement: Finishing a round
The application SHALL run the units service's finish for a reported round and act on its result:
- a green receipt SHALL end the build as `green`, whatever the unit's status, and rest the implementer session;
- a red receipt after which the unit is `stuck` SHALL end the build as `stuck`;
- a red receipt whose run in the change worktree could not run SHALL halt the build with `verify-cannot-run`;
- any other red receipt SHALL start the next round without a turn of the main agent;
- a refusal with `no-commits`, `missing-trailer`, or `dirty-worktree` while the unit worktree itself has uncommitted changes SHALL be sent to the implementer with its reason, using no round, at most 3 times in one round, after which the build halts with `finish-refused`;
- `change-paused` SHALL wait for the resume, `cancelled` SHALL leave the build finishing, and any other refusal SHALL halt the build with its code.

A build that ends `stuck`, or halts for a reason other than a stop, SHALL rest its implementer session when that is idle, and close it when it was never launched.

At most one finish per change SHALL run at a time.

#### Scenario: Red round continues by itself
- **WHEN** round 1 finishes red
- **THEN** the implementer receives the task of round 2, and the main session received no Input

#### Scenario: Green ends the loop with an open finding
- **WHEN** the round that fixes a finding is green while the finding is still open
- **THEN** the build has ended `green`, no further round starts, and the message to the main agent names the finding as still to be closed

#### Scenario: After the last round
- **WHEN** round 5 finishes red
- **THEN** one Stuck request about the unit exists, the build has ended `stuck`, no session receives a further task, and dispatching the unit is refused with `unit-stuck`

#### Scenario: Missing trailer costs no round
- **WHEN** the finish is refused with `missing-trailer` naming `9f3e2a1`, and the implementer amends the commit and reports again
- **THEN** the implementer received an Input naming `9f3e2a1`, and the finish that follows is still the same round

#### Scenario: Dirty change worktree halts
- **WHEN** the finish is refused because the change worktree has uncommitted changes
- **THEN** the build is halted, the implementer receives nothing, and the main agent is told

#### Scenario: Verify cannot run after the merge
- **WHEN** a unit's run is green, its merge succeeds and `Verify` cannot run in the change worktree
- **THEN** the build is halted with `verify-cannot-run`, the receipt counts as a round, and no further round starts

#### Scenario: Two units finish together
- **WHEN** units `form` and `api` of one change are reported at the same time
- **THEN** the second finish starts after the first has ended

#### Scenario: Finding closed during the round
- **WHEN** a merged unit is dispatched to fix a finding, the implementer commits, the finding is closed `rejected`, and the implementer then reports while `Verify` exits 0
- **THEN** the commit is merged, the build has ended `green`, and the unit is `done`

#### Scenario: Finding closed and nothing committed
- **WHEN** the same finding is closed after the start receipt is recorded and before the implementer commits anything, and the implementer reports while `Verify` exits 0
- **THEN** the build has ended `green` with one more green round, nothing was sent back to the implementer, and the unit is `done`

#### Scenario: Halted build of a closed finding
- **WHEN** the build of such a round halted with `no-report` or `session-closed` before a finish receipt was recorded, the contract is unchanged, the finding is then closed, and the unit is dispatched again
- **THEN** the same round continues without a second start receipt, and the build ends `green` after a green finish

### Requirement: Turn without a report
When an implementer's turn ends without a report, while no Input waits for the session and no question to the main agent is unanswered, the application SHALL remind it once in the round to report; when the next such turn ends without a report the build SHALL halt with `no-report`.

#### Scenario: Dispatched again after silence
- **WHEN** a build halted with `no-report` in round 2 is dispatched again and reuses its session
- **THEN** the session receives the task of round 2 again, and can be reminded once more

#### Scenario: Reminder, then halt
- **WHEN** the implementer ends two turns of a round without a report
- **THEN** it received one reminder after the first, and after the second the build is halted with `no-report` and the main agent is told

### Requirement: Questions and notes
Asking the parent SHALL take the implementer's task id and a question of 1 to 4000 characters, send it to the main session as a `signal` with the question as data, and mark the build as waiting for an answer. On a change without a main session nobody can answer: the build SHALL NOT be marked, so a turn without a report is handled as usual. Sending a note SHALL take a unit and a text of 1 to 4000 characters, enqueue it to the unit's implementer as an `instruction`, and clear that mark. Both MUST be refused with `round-not-open` when the build is not building.

#### Scenario: Waiting for an answer is not silence
- **WHEN** the implementer asks a question and ends its turn
- **THEN** no reminder is sent, and the main session holds one `signal` with the question

#### Scenario: Question without a main session
- **WHEN** the implementer asks a question on a change without a main session and ends its turn
- **THEN** the implementer is reminded once, and the build is halted with `no-report` after the next turn without a report

#### Scenario: Answer clears the wait
- **WHEN** the main agent then sends a note, and the implementer's next turn ends without a report
- **THEN** the implementer receives the note and then one reminder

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

### Requirement: Dispatching a reviewer
Dispatching a reviewer SHALL take a change, a subject (the whole change or one unit) and an optional persona (`security`, `performance` or `ui`), open a review round for a new session, then open that session and give it its task, and return the round and session ids. It MUST be refused with `change-not-active`, `change-paused`, `wrong-phase` (the phase is not of kind `build` or `review`), `invalid-persona` or `unit-not-built` (the unit's latest finish is not green), and a refusal to open the round SHALL be returned unchanged with its details; in all these cases no session SHALL be opened. When the session cannot be opened or its task not enqueued, the round SHALL be cancelled and the call SHALL fail with `session-unavailable`.

#### Scenario: Whole-change review
- **WHEN** a reviewer without a persona is dispatched for a change in `review`
- **THEN** round 1 is open for the whole change with that session as reviewer, and the session's role prompt is that of persona `whole-change`

#### Scenario: Performance persona
- **WHEN** a reviewer with persona `performance` is dispatched
- **THEN** its role prompt is that of persona `performance`

#### Scenario: Round refused
- **WHEN** a reviewer is dispatched for a subject whose previous round has an open finding
- **THEN** the result is `previous-round-open-findings` with the finding ids and no session is opened

#### Scenario: Session cannot be opened
- **WHEN** the round opens and the pool refuses the session
- **THEN** the result is `session-unavailable`, the round is cancelled, and a new dispatch opens the next round

### Requirement: Reviewer task
A reviewer SHALL always be a new session. Its task SHALL name the reviewed commit, the diff range and the persona, list the pack skills of the matching reviewer policy, and say that the reviewer works in the change's worktree, which is locked and may move past the reviewed commit, so that the range is read with git. The range SHALL end at the round's reviewed commit and start:
- for a re-review, at the commit reviewed by the latest completed round of the same subject and persona in the same phase, in any iteration; rounds of another phase do not count, so the first review in a phase sees the whole diff;
- for a first whole-change review, at the merge base of the change branch and the integration branch;
- for a first unit review, at the unit's first start receipt, ending at the unit's latest finish.

The task of a re-review SHALL hold that round's findings with their dispositions as data, and say to check each fix and to report new defects only inside the range. The session SHALL be opened with a work brief of kind `reviewer` holding the size of the diff, and its work SHALL name, as `implementerModel` for the decider, the model that built the work: the implementer's, or the main session's for an inline unit; for a whole change, the model that built most units, the first in plan order on a tie.

#### Scenario: First review range
- **WHEN** the integration branch was merged into the change branch and a first whole-change reviewer is dispatched
- **THEN** its range starts at the merge base, so the commits merged in are not part of it

#### Scenario: Task names the shared worktree
- **WHEN** a reviewer is dispatched
- **THEN** its session is opened in the change's worktree, and its task names the reviewed commit and does not ask for a checkout

#### Scenario: Re-review is scoped and fresh
- **WHEN** round 1 reviewed `abc1` with finding `f1`, closed `fixed`, the head is now `abc2`, and a reviewer is dispatched again
- **THEN** a session other than the first one receives a task with range `abc1..abc2` that holds `f1` and its disposition

#### Scenario: Cancelled round is not the base
- **WHEN** round 1 reviewed `abc1`, round 2 at `abc2` was cancelled, and round 3 is opened at `abc3`
- **THEN** its range is `abc1..abc3`

#### Scenario: Review of an earlier phase is not the base
- **WHEN** a whole-change round was completed at `abc1` in the `build` phase, the change enters `review` with the head still `abc1`, and a whole-change reviewer is dispatched
- **THEN** its range starts at the merge base and ends at `abc1`, and its task holds no findings of the earlier round

### Requirement: Dispatching a verifier
Dispatching a verifier SHALL take a change and 1 to 20 findings and open one new verifier session whose task holds each finding as data. It MUST be refused with `change-not-active`, `change-paused`, `wrong-phase` (the phase is not of kind `build` or `review`), `invalid-findings` (none, more than 20, or repeated ids) or `finding-not-open` naming every finding that is not an open finding of the change.

#### Scenario: Verifier for a finding
- **WHEN** a verifier is dispatched for open finding `f1`
- **THEN** a new verifier session receives a task with `f1`'s location, evidence and suggested fix as data

#### Scenario: Closed finding
- **WHEN** a verifier is dispatched for open `f1` and closed `f2`
- **THEN** the result is `finding-not-open` naming `f2`, and no session is opened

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

### Requirement: Stopping reviews
Running review and verifier dispatches SHALL be stopped when the change enters another phase or iteration than the one they were opened in, is interrupted, abandoned or merged, and when their session is closed by anyone else. Stopping SHALL close the session, cancel an open round, and send the main session a `notice`.

#### Scenario: Return from review
- **WHEN** a change with a running reviewer returns from `review` to `build`
- **THEN** the reviewer session is closed, its round is cancelled, and the exit check of `review` later reports no `review-open` for it

### Requirement: No model for a subagent
When the pool reports that a subagent's launch is blocked because no model or no sandbox is available, the build SHALL halt with `no-model` or `no-sandbox`, or the review dispatch SHALL be cancelled with that reason, its session SHALL be closed, and the main agent SHALL be told by a `signal`. Waiting for a free slot SHALL NOT end anything.

#### Scenario: No implementer model
- **WHEN** a unit is dispatched while no model is enabled for implementers
- **THEN** the build is halted with `no-model` and the main agent is told

#### Scenario: No sandbox for a reviewer
- **WHEN** a reviewer is dispatched on a host whose sandbox check fails
- **THEN** its round is cancelled and the main agent is told

### Requirement: Continuing after a restart
At app start the application SHALL first record every stop whose condition holds in the stored facts (the change is closed, was interrupted after the dispatch or is in another phase; the unit is dropped or has another contract) and cancel each review dispatch that was still being opened. After the session pool's recovery has ended it SHALL carry out those stops, close the sessions left open by finished builds that no longer hold, and continue every other active build and running dispatch: one whose latest session was closed is stopped, one whose latest session failed gets a replacement, a starting one starts, a reported one whose implementer is not running and has no Input waiting finishes, a finishing one finishes unless its receipt is stored, a completed review ends, and a silent idle subagent with no Input waiting is reminded. Commands SHALL wait only for the first part; they MUST NOT wait for the recovery, a `Verify` run or an agent. A round MUST NOT be lost, repeated or counted twice.

#### Scenario: Stop between a red finish and the next round
- **WHEN** the app stops right after the red receipt of round 2 is stored, and starts again
- **THEN** round 3 starts once and no second finish of round 2 runs

#### Scenario: Stop during Verify
- **WHEN** the app stops while the finish of round 1 runs `Verify`, and starts again
- **THEN** the finish runs again and one receipt of round 1 exists

#### Scenario: Stop before the task was delivered
- **WHEN** the app stops after the implementer session was opened and before its task was enqueued, and starts again
- **THEN** the same session receives the task once and no second session is opened

#### Scenario: Stop between the report and the finish
- **WHEN** the app stops after a reported implementer's turn ended and before the finish began, and starts again
- **THEN** the finish runs once

#### Scenario: Close missed before the stop of the app
- **WHEN** an implementer session was closed by someone else, the app stopped before the loop handled it, and it starts again
- **THEN** the build is halted with `session-closed` and no replacement is opened

#### Scenario: Cut turn of a reported implementer
- **WHEN** the app stops during an implementer's turn after its report, and starts again
- **THEN** the finish runs only after the turn that continues the work has ended

#### Scenario: Command during the start
- **WHEN** a unit is dispatched right after the start while the finish of another unit is continued
- **THEN** the dispatch answers without waiting for that finish

#### Scenario: Missed stop
- **WHEN** a change with a building unit returned to `define` and the app stopped before the loop handled it, and it starts again
- **THEN** the build is halted with `phase-left` and its session is closed

#### Scenario: Implementer was silent at the stop
- **WHEN** the app starts with a building unit whose implementer is idle, has read every Input and has not reported
- **THEN** the implementer receives a reminder

#### Scenario: Half-opened review
- **WHEN** the app stops after a review round was opened and before its session was, and starts again
- **THEN** the round is cancelled

### Requirement: Failed steps
A step of a build that throws SHALL be retried after 1, 5 and 30 seconds, and then halt the build with `internal-error`. A failure SHALL be logged with ids and a code only, and MUST NOT stop other builds or the app start.

#### Scenario: Transient failure
- **WHEN** opening the implementer session throws once
- **THEN** the session is opened after 1 second and the round continues

#### Scenario: Lasting failure
- **WHEN** a step of `form` keeps throwing while `api` builds
- **THEN** `form` is halted with `internal-error` after 4 tries, the main agent is told, and `api` is not affected

### Requirement: Attempts read
`attempts(changeId)` SHALL return, in one call with a fixed number of queries, every attempt of the change's units in order: unit, budget start, round, session and report. An unknown change returns an empty list.

#### Scenario: Attempts of a stuck unit
- **WHEN** a unit is stuck after five reported rounds
- **THEN** the read lists five attempts, rounds 1 to 3 with one session and 4 and 5 with another, each with its report

### Requirement: Fix loop tracing
Each command and driver step SHALL run in a span `fix_loop.<name>` with `change.id` and, when known, `unit.id`; a refusal or halt SHALL set `error.code`. Logs and spans MUST NOT hold agent-written text, `Verify` output or finding text.

#### Scenario: Halt is traced
- **WHEN** a build halts with `green-at-start`
- **THEN** a span with that unit's id has `error.code` `green-at-start`

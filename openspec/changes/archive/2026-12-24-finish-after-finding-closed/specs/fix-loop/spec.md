## MODIFIED Requirements

### Requirement: Implementer task
The task of a round SHALL be a task packet naming the unit, its files, its `Verify` command, the commit trailer, the round and the budget, with the covered requirements and scenarios as data. From round 2 it SHALL also hold, as data, the latest failure (the output tail of the failed run, or the conflicting paths of a refused merge) and the unit's open findings. A new session of a later round, or of a restarted budget, SHALL also receive the report and outcome of every earlier attempt, and from round 4 the statement that earlier implementers tried this and that it now owns the unit. When the unit has open findings, the task SHALL say that `Verify` may already pass. When the unit's latest finish is green for its current contract and no finding that keeps the unit from done is open (one routed to reopen the unit, or one of the unit's own review rounds, whatever its route), the task SHALL say that nothing is left to fix and that the implementer may report without a new commit.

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

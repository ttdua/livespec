## ADDED Requirements

### Requirement: Finish of a changed contract
When the unit's digest at the time a finish would be recorded differs from the digest its `Verify` ran for, the finish SHALL be refused with `unit-changed`, recording no receipt and counting no round. A merge already made stays on the change branch.

#### Scenario: Amendment approved during a finish
- **WHEN** an amendment giving `form` a new `Verify` is approved while `form`'s finish runs the old one, which exits 0
- **THEN** the finish is refused with `unit-changed`, no receipt is recorded and `form` is not `done`

### Requirement: Worktree of a unit being fixed
The cleanup of worktrees left behind by done units MUST NOT remove the worktree or the branch of a unit that has a start receipt after its last finish receipt, whatever its status. Closing the finding a round works on makes the unit `done` while its commits are not merged yet.

#### Scenario: Finding closed during its fix
- **WHEN** a merged unit is reopened by a finding, started again and has a new commit, the finding is closed, and another unit of the change is then started
- **THEN** the unit's worktree and branch still exist and hold that commit

#### Scenario: Leftover worktree is still removed
- **WHEN** a unit is done, its last receipt is its green finish and its worktree still exists, and another unit is started
- **THEN** that worktree and its branch are removed

### Requirement: Cancelled evidence commands
A start or finish whose caller cancels it before its receipt is stored SHALL be refused with `cancelled`, recording no receipt, counting no round and raising no Stuck request, whichever run was cancelled.

#### Scenario: Cancelled after the merge
- **WHEN** a finish is cancelled while `Verify` runs in the change worktree, and `finish` is then called again with `Verify` exiting 0
- **THEN** the first result is `cancelled` with no receipt, and the second records one green receipt for the same round

## MODIFIED Requirements

### Requirement: Clean worktree and unit trailer
`finish(unitId)` SHALL be refused, before any `Verify` run and without counting a round, checked in this order, with the refusals of `start` up to `unit-dropped`, then `unit-stuck`, `unit-not-running` for a unit without a start receipt after its last finish, `dirty-worktree` when the unit worktree or the change worktree has uncommitted changes, `no-commits` when the unit worktree head is still the start sha (allowed when the unit's latest finish receipt merged that head and its run in the change worktree could not run, so only the evidence is missing), and `missing-trailer` when a non-merge commit on the first-parent chain from the start sha to the head lacks the trailer `Livespec-Unit: <change>/<unit>` or names another unit; that refusal SHALL name each such commit by short sha and the expected trailer. Merge commits SHALL be exempt, and commits a merge brings in SHALL NOT be checked or recorded as the unit's commits; a range holding only a merge (as after merging the change branch into the unit worktree to resolve a conflict) is not `no-commits`.

#### Scenario: Finishing with uncommitted changes is refused
- **WHEN** unit `form` is running and its worktree has an uncommitted file
- **THEN** `finish` is refused with `dirty-worktree`, `Verify` is not run, and no round is counted

#### Scenario: Missing trailer
- **WHEN** `form`'s second commit `9f3e2a1` has no trailer
- **THEN** `finish` is refused with `missing-trailer` naming `9f3e2a1` and `Livespec-Unit: add-login/form`

#### Scenario: Merged-in commits are not the unit's
- **WHEN** `form`'s range holds a merge of the change branch that brought commits without trailers, and every other commit has the trailer
- **THEN** `finish` is not refused for trailers and the receipt lists only `form`'s own commits

#### Scenario: Conflict resolved by a merge only
- **WHEN** `form`'s previous finish was red with a merge conflict, it is started again, and its only new commit merges the change branch into the unit worktree
- **THEN** `finish` is not refused, runs `Verify`, and merges `form` into the change branch

#### Scenario: Evidence repeated after an environment failure
- **WHEN** `form`'s latest finish merged its head but `Verify` could not run in the change worktree, `form` is started again without a new commit, and `Verify` now exits 0
- **THEN** `finish` is not refused and records a green receipt, and `form` is `done`

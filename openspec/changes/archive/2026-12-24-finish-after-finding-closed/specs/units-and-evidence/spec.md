## MODIFIED Requirements

### Requirement: Clean worktree and unit trailer
`finish(unitId)` SHALL be refused, before any `Verify` run and without counting a round, checked in this order, with the refusals of `start` up to `unit-dropped`, then `unit-stuck`, `unit-not-running` for a unit without an open round (see "Derived unit status"), `dirty-worktree` when the unit worktree or the change worktree has uncommitted changes, `no-commits` when the unit worktree head is still the start sha (allowed in the two cases below), and `missing-trailer` when a non-merge commit on the first-parent chain from the start sha to the head lacks the trailer `Livespec-Unit: <change>/<unit>` or names another unit; that refusal SHALL name each such commit by short sha and the expected trailer. Merge commits SHALL be exempt, and commits a merge brings in SHALL NOT be checked or recorded as the unit's commits; a range holding only a merge (as after merging the change branch into the unit worktree to resolve a conflict) is not `no-commits`.

A finish whose unit worktree head is still the start sha SHALL be allowed when:
- the unit's latest finish receipt merged that head and its run in the change worktree could not run, so only the evidence is missing; or
- the unit has a green merged finish receipt for its current digest and none of its findings is open, so the round has nothing left to fix.

From there on such a finish SHALL be handled like any other: it runs `Verify`, and its receipt counts as a round.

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

#### Scenario: Round without a commit after its finding was closed
- **WHEN** the merged unit `form` is reopened by a finding and started, the finding is closed, no review round of `form` is open, and `finish` is called without a new commit while `Verify` exits 0
- **THEN** a green receipt without commits is recorded as the next round, and `form` is `done`

#### Scenario: Red round without a commit
- **WHEN** the same `finish` is called while `Verify` exits 1
- **THEN** a red receipt is recorded as the next round and `form` is not `done`

#### Scenario: Commit of an earlier red round
- **WHEN** a fix round of the merged unit `form` finished red with a commit, its finding is closed, no review round of `form` is open, and the next round finishes without a new commit while `Verify` exits 0
- **THEN** the earlier commit is merged into the change branch, the receipt lists no commits and `form` is `done`

#### Scenario: No commit while a finding is open
- **WHEN** the merged unit `form` is reopened by a finding and started, and `finish` is called without a new commit while the finding is open
- **THEN** the result is `no-commits`, `Verify` is not run and no round is counted

### Requirement: Derived unit status
A unit's status SHALL be derived, never set, from its receipts, the lock, its dependencies and its review state read through the `UnitReviews` port, as the first that applies: `done` (its latest finish receipt for the current locked digest is green with a merge commit, its latest review round is clean or none ran, none of its findings is open, and it has no open round), `stuck` (budget used and not done), `running` (it has an open round), `reopened` (a green merged finish receipt for the current digest exists but it is not done), `blocked` (plan not locked, or a dependency not done) and `ready`. A unit has an open round when its last receipt is a start receipt for its current digest. Closing a finding MUST NOT end an open round, whatever the disposition. A status SHALL carry the reasons that produced it.

#### Scenario: Done needs a merged green receipt
- **WHEN** unit `form` has a red receipt only, and unit `api` has a green receipt whose merge commit is on the change branch
- **THEN** `form` is not done and `api` is `done`

#### Scenario: Open finding of any severity keeps a unit from done
- **WHEN** `api` has a green merged receipt and the reviews fake reports one open `nit` finding on it
- **THEN** `api` is `reopened` with reason `open-findings`

#### Scenario: Fix of a finding is a round
- **WHEN** the reopened `api` is started, fixed with a trailered commit and finished green, and the reviews fake then reports its findings closed and its latest round clean
- **THEN** the receipt is the next round of `api`'s budget and `api` is `done`

#### Scenario: Reopened unit being fixed is running
- **WHEN** the reopened `api` is started
- **THEN** `api` is `running`, and after a red finish it is `reopened` again

#### Scenario: Finding closed while its fix runs
- **WHEN** the reopened `api` is started, its finding is closed, and `form`, which depends on `api`, is then started
- **THEN** `api` is `running`, `form` is refused with `unit-blocked`, and `nextPhase` lists `unit-not-done` for `api`

#### Scenario: Dependent unit that already started
- **WHEN** `form`, which depends on `api`, is `running`, `api` is reopened and started, and the finding of `api` is closed
- **THEN** `form` is still `running` and its `finish` is not refused for the dependency

#### Scenario: Commit finished after its finding was closed
- **WHEN** the reopened `api` is started and has a new trailered commit, its finding is closed, no review round of `api` is open, and `finish` is called while `Verify` exits 0
- **THEN** the commit is merged into the change branch, a green receipt is recorded and `api` is `done`

#### Scenario: Green last round
- **WHEN** a unit finishes green on the last round of its budget, none of its findings is open and no review round of it is open
- **THEN** it is `done`, and no Stuck request is raised

### Requirement: Worktree of a unit being fixed
The cleanup of worktrees left behind by done units MUST NOT remove the worktree or the branch of a unit that has a start receipt after its last finish receipt, whatever its status. This includes a `done` unit whose start receipt is for another contract than its current one.

#### Scenario: Finding closed during its fix
- **WHEN** a merged unit is reopened by a finding, started again and has a new commit, the finding is closed, and another unit of the change is then started
- **THEN** the unit's worktree and branch still exist and hold that commit

#### Scenario: Leftover worktree is still removed
- **WHEN** a unit is done, its last receipt is its green finish and its worktree still exists, and another unit is started
- **THEN** that worktree and its branch are removed

#### Scenario: Contract changed back during a round
- **WHEN** a merged unit's contract is changed, the unit is started, its contract is changed back so that it is `done` again, and another unit of the change is then started
- **THEN** the unit's worktree and branch still exist

# units-and-evidence Specification

## Purpose

TBD

## Requirements

### Requirement: Units package
The repository SHALL contain the workspace package `@livespec/units` at `packages/units`, following the workspace package conventions, with a root entry (domain types and decisions, service, ports, migrations, SQLite repository, item source), `@livespec/units/edits` (the edits of a classification, without storage), `@livespec/units/fakes` (in-memory repository and a fake of every port) and `@livespec/units/testing` (repository contract suite). Its runtime dependencies MUST be only `@livespec/contracts`, `@livespec/references` (for the item source types), `@livespec/store`, `kysely` and `valibot`; it MUST NOT import `@livespec/changes`, `@livespec/requests`, `@livespec/repo-git`, `@livespec/decider` or `@livespec/di`. Modules under `packages/units/src/domain/` MUST import only `@livespec/contracts` and other domain modules, and MUST NOT read the clock, generate ids or random values, hash, or call Bun or process APIs. Repository tests MUST enforce both rules.

#### Scenario: Entries resolve
- **WHEN** the repository tests import the root, `edits`, `fakes` and `testing` entries
- **THEN** each import succeeds and the package declares no runtime dependency outside the five allowed, and the module graph of `edits` holds neither `kysely` nor `@livespec/store`

#### Scenario: Domain stays pure
- **WHEN** the repository guard scans `packages/units/src/domain/`
- **THEN** it finds no other import and no use of `Date.now()`, `new Date()`, `Math.random()`, `crypto.`, `Bun.` or `process.`

### Requirement: Unit contract
A unit SHALL have a name, the requirements it covers, the scenarios it covers, the files it touches, the names of the units it depends on, and exactly one `Verify` command line. The name MUST match `^[a-z0-9]+(-[a-z0-9]+)*$`, be at most 41 characters, and be unique among the units of the change, dropped ones included. Covers MUST be non-empty and every covered requirement MUST be known to the change's spec, which is the living docs with the change's delta applied, so a requirement the delta removes is not known; every scenario MUST name a covered requirement and a scenario of that requirement; files MUST be non-empty relative paths without `..`; `Verify` MUST be one non-empty line; depends MUST name other units of the plan and MUST NOT form a cycle. A unit's digest SHALL be computed from its contract only (covers, scenarios, files, depends, `Verify`), so the same contract always has the same digest and difficulty, tags and build mode never change it.

#### Scenario: Every invalid field is listed
- **WHEN** a plan is written with a unit named `Form`, a unit with two `Verify` lines, a unit covering an unknown requirement and two units depending on each other
- **THEN** the result is `invalid-plan` listing an issue at the name, the `Verify`, the covered requirement and the dependency cycle, and nothing is stored

#### Scenario: Removed requirement cannot be covered
- **WHEN** the change's delta removes requirement `Legacy login` and a plan is written with a unit covering it
- **THEN** the result is `invalid-plan` with an issue at that unit's covered requirement

#### Scenario: Classification does not change the digest
- **WHEN** a unit's difficulty, tags and build mode are changed and its contract is not
- **THEN** its digest is unchanged

### Requirement: Unit classification
Every unit SHALL have a difficulty (`low`, `medium`, `high`), tags (capability tags) and a build mode (`inline`, `subagent`) with who proposed it: `main-agent`, `decider`, `rules` or `user`. The tags SHALL be the given tags plus the tags inferred from the unit's files with the decider-rules inference table (`frontend`, `data`, `infrastructure`). A build mode given by the main agent SHALL stand with proposer `main-agent`; otherwise a rewritten unit whose build mode was set by `user` SHALL keep it, a unit whose contract, difficulty and tags are unchanged in a plan with the same number of units SHALL keep what the port decided before, and for any other unit the `BuildModeAdvisor` port SHALL decide it and the proposer SHALL be the source it reports (`decider` or `rules`). A classification SHALL be set only by a plan write, by an applied amendment that adds a unit, and by the approval of the plan (see "Approval of a plan").

#### Scenario: Proposer recorded
- **WHEN** a plan of two units is written, one with build mode `inline` and one without, and the advisor fake answers `subagent` from `rules`
- **THEN** the first unit has `inline` by `main-agent` and the second `subagent` by `rules`

#### Scenario: Tags inferred from files
- **WHEN** a unit with tags `[backend]` and files `web/Button.svelte` and `db/migrations/002.ts` is written
- **THEN** its tags are `backend`, `frontend` and `data`

#### Scenario: User edits the build mode
- **WHEN** the user approves the plan with a unit's build mode edited to `inline`
- **THEN** the unit has `inline` by `user` and its digest is unchanged, and after a return to `plan` a `writePlan` that gives no build mode for it keeps `inline` by `user`

### Requirement: Writing the plan
`writePlan(changeId, units)` SHALL write the whole plan of a started, open, not paused change whose current phase is of kind `plan` and whose plan is unlocked; it MUST be refused with `change-not-found`, `not-started`, `change-closed`, `change-paused`, `wrong-phase`, `plan-locked` or, after the approval of the plan, `gate-approved` in those states, and with `invalid-plan` listing every issue when any unit is invalid. Units SHALL be matched to stored units by name, dropped ones included: a matched unit keeps its id and its receipts (a dropped one is restored), a new one gets a new id, and a stored unit left out SHALL be dropped. Units are never deleted. The plan SHALL record the change branch head as its base, and after commit SHALL start one `Verify` run on that base per unit not dropped; a run that is known already is not started again.

#### Scenario: Plan written in plan
- **WHEN** a change in `plan` writes units `form` and `api`
- **THEN** both are stored with ids, the plan's base is the change branch head, and two base runs were started on it

#### Scenario: Plan outside a plan phase is refused
- **WHEN** a change in `build` writes a plan
- **THEN** the result is `wrong-phase` and nothing is stored

#### Scenario: Rewrite keeps ids
- **WHEN** a plan with `form` and `api` is written again with `form` changed and `api` left out
- **THEN** `form` keeps its id with a new digest and `api` is dropped

#### Scenario: Rewrite restores a dropped unit
- **WHEN** the plan is written again with `form` and `api`
- **THEN** `api` is restored with its earlier id

### Requirement: Plan checks
The service SHALL report, for a phase of kind `plan`, the issues of each core check the phase names, and only those, and none once the gate of the current iteration is approved, because the approval checked the plan and closed it: `units-format` (the plan has at least one unit and every stored unit is valid), `coverage` (every scenario of every requirement the change's delta adds or modifies is covered by a unit; a change without a delta has no gap), `unit-classification` (every unit has a difficulty, a build mode with a proposer and its inferred tags), `verify-red-on-base` and `size-limits`. Each issue SHALL carry the source `units`, a code, a message and the unit id as subject when it concerns one unit.

#### Scenario: Coverage gap
- **WHEN** the delta adds a requirement with scenarios `ok` and `expired` and the only unit covers `ok`
- **THEN** `coverage` reports a `coverage-gap` issue naming the requirement and `expired`

#### Scenario: Only named checks run
- **WHEN** a phase of kind `plan` names only `units-format` and the plan has a coverage gap
- **THEN** no coverage issue is reported

#### Scenario: Approved plan is not checked again
- **WHEN** the plan of an approved gate is asked for its issues after the base run of a unit is gone
- **THEN** no issue is reported and `nextPhase` enters `build`

### Requirement: Verify red on base
`verify-red-on-base` SHALL require, for each unit not dropped, that its latest base run read from the Verify runs of the change (matched by unit name, the plan's base sha and the unit's current `Verify` command) finished `red`. A run that finished `green` SHALL report `green-on-base`; `cannot-run` SHALL report `base-run-cannot-run` and MUST NOT count as red; a run still running SHALL report `base-run-pending`; a unit without such a run SHALL report `base-run-missing`. Base runs are read from the runner, never stored with the unit. A run that is missing or could not run SHALL be started again by writing the plan or by "Conditions of the Plan gate". The runs MUST NOT touch the change worktree.

#### Scenario: Green on base fails the plan check
- **WHEN** unit `api`'s `Verify` exits 0 on the base
- **THEN** `verify-red-on-base` reports `green-on-base` for `api` and `nextPhase` from `plan` is refused with `phase-incomplete` listing it

#### Scenario: Missing tool is not red
- **WHEN** unit `form`'s base run cannot run with reason `not-found`
- **THEN** the check reports `base-run-cannot-run` for `form`

#### Scenario: Red on base passes
- **WHEN** every unit's base run for its current digest finished `red`
- **THEN** `verify-red-on-base` reports no issue

### Requirement: Size limits
When the change has a spec delta, `size-limits` SHALL report `too-many-units` when the plan has more units (dropped ones excluded) than the pinned pack's `limits.max_units` (8 when absent), and `too-many-capabilities` when the delta touches more capabilities than `limits.max_capabilities` (3 when absent); the capabilities a delta touches are the distinct capabilities of its capability operations and of the requirements its requirement operations add, modify or remove. It SHALL report nothing for a change without a spec delta, and nothing once `PlanGates` reports the gate of the current plan phase and iteration approved, which waives it.

#### Scenario: Nine units with a delta
- **WHEN** a change with a delta writes nine units under a pack without limits
- **THEN** `size-limits` reports `too-many-units`

#### Scenario: Fix without a spec change has no size limit
- **WHEN** a change without a delta writes nine units
- **THEN** `size-limits` reports nothing

#### Scenario: Approved gate waives the limit
- **WHEN** the Plan gate of the current iteration is approved for the nine-unit plan
- **THEN** `size-limits` reports nothing

### Requirement: Plan lock
The plan SHALL lock when its change enters a phase after its plan phase: on `change.phase-entered` of a phase kind other than `specify` and `plan`, and, when that event was missed, on the next start, finish or amendment of the change. Locking SHALL record each unit's digest as its locked digest. For an active change that is past its plan phase, `writePlan` MUST be refused: with `wrong-phase` in a phase of another kind than `plan`, and with `plan-locked` in a later phase of kind `plan`. A return to a phase of kind `specify` or `plan` SHALL unlock the plan and keep every receipt; a unit whose contract is then rewritten gets a new digest, and receipts recorded for an earlier digest MUST NOT count for it.

#### Scenario: Leaving plan locks it
- **WHEN** a change moves from `plan` to `build`
- **THEN** every unit's locked digest equals its digest and `writePlan` is refused with `wrong-phase`

#### Scenario: Missed event still locks
- **WHEN** a change is in `build` with an unlocked plan because the `change.phase-entered` event was not handled, and a unit is started
- **THEN** the plan is locked before the start is decided

#### Scenario: Return unlocks
- **WHEN** the same change returns to `plan` and rewrites unit `form`'s `Verify`
- **THEN** the plan is unlocked, `form` has a new digest, and its earlier green receipt no longer makes it done

### Requirement: Unit amendments
After the lock, a change in a phase after its plan phase SHALL change its plan only through `requestAmendment` with an operation `edit` (a full replacement contract of an existing unit), `add` (a new unit with a name no unit of the change has) or `drop` (a unit not done), a reason and the asking session. An `edit` or `drop` of a stuck unit SHALL be allowed; it is the way out of a Stuck request answered `stop`, besides a return to an earlier phase. The whole resulting plan MUST pass the contract rules; dropping a done unit or a unit another remaining unit depends on, and a second pending amendment for the same unit name, MUST be refused with `invalid-amendment`. A valid amendment SHALL open one `amendment` request through the `UnitRequests` port, about the unit for an edit or a drop and about the change for an add, and store the amendment as pending, keyed by unit name, in one transaction. The request SHALL be opened only after every check has passed, so a refused or failed `requestAmendment` MUST leave no request. When that request is answered `approve`, the amendment SHALL be applied: an edit replaces the contract and its locked digest, an add creates a locked unit classified as in "Unit classification", a drop marks the unit dropped; an applied edit of a stuck unit SHALL restart its budget. An applied edit or drop SHALL also remove the Stuck request id the unit holds, whether or not the unit is still stuck, and withdraw that request as "End of a stuck episode" says. For an edit the reason SHALL be that the unit is no longer stuck, also when the new contract leaves it stuck, because the earlier episode is over. Any other answer or a withdrawal SHALL record it rejected and change no unit.

#### Scenario: Approved edit changes the lock
- **WHEN** unit `form`'s `Verify` is amended in `build` and the amendment request is answered `approve`
- **THEN** `form` has the new `Verify`, its locked digest equals its new digest, and its status is not done

#### Scenario: Unapproved amendment changes nothing
- **WHEN** an amendment to drop `api` is requested and the request is withdrawn
- **THEN** `api` is still in the plan and the amendment is rejected

#### Scenario: Dropping a dependency is refused
- **WHEN** a drop of `api` is requested while `form` depends on `api`
- **THEN** the result is `invalid-amendment` and no request is opened

#### Scenario: Failed amendment leaves no request
- **WHEN** a valid amendment is requested and storing the pending amendment fails
- **THEN** the command fails and no `amendment` request is stored

#### Scenario: Failed amendment request stores nothing
- **WHEN** a valid amendment is requested and opening its request fails
- **THEN** the command does not succeed, no pending amendment is stored and the plan version is unchanged

#### Scenario: Refused on the reloaded plan
- **WHEN** another amendment of the same unit becomes pending after the plan was read and before the command writes
- **THEN** the result is `invalid-amendment` and the refused command has opened no request

#### Scenario: Applied amendment ends the stuck episode
- **WHEN** two stuck units have open Stuck requests, and approved amendments edit the first and drop the second
- **THEN** both Stuck requests are withdrawn, neither unit holds a request id, and the next finish of the first is round 1

#### Scenario: Edit approved before the end of the episode was recorded
- **WHEN** the Stuck request of a unit with a green last round is answered `stop`, its finding is closed, an edit that changes its contract is approved before the end of the episode is recorded, and `start` is called
- **THEN** the edit removes the request id and keeps the used budget, the `start` is refused with `unit-stuck`, and a new Stuck request is raised

### Requirement: Start receipt
`start(unitId)` SHALL be refused, checked in this order, with `change-not-found`, `not-started` or `change-closed`, `change-paused`, `wrong-phase` (the current phase is not of kind `build`; a unit reopened in a later phase is fixed after a return to the build phase), `plan-not-locked`, `unit-not-found`, `unit-dropped`, `unit-done`, `unit-running`, `unit-stuck`, `unit-blocked` (a dependency is not done) and, after the unit worktree is opened, `dirty-worktree` when it has uncommitted changes. Otherwise it SHALL run `Verify` in the unit worktree at its head and record a start receipt with that head sha, the run id, the outcome, the exit code and the redacted output tail. The first start for a digest MUST be `red`: `green` SHALL be refused with `green-at-start`. Any later start for the same digest (after a red finish, or of a reopened unit) SHALL record any outcome except `cannot-run`. `cannot-run` SHALL always be refused with `verify-cannot-run`, recording nothing.

#### Scenario: Red start is recorded
- **WHEN** unit `form` is ready, its worktree is clean and its `Verify` exits 1
- **THEN** a start receipt with the unit worktree head and exit 1 is recorded and `form` is `running`

#### Scenario: Green at start is refused
- **WHEN** unit `form`'s `Verify` exits 0 at its first start
- **THEN** the result is `green-at-start` and no receipt is recorded

#### Scenario: Dependency not done
- **WHEN** `form` depends on `api` and `api` is not done
- **THEN** starting `form` is refused with `unit-blocked`

#### Scenario: Restart after a red finish
- **WHEN** `form` finished red and is started again while its `Verify` exits 0 at the unit worktree head
- **THEN** a start receipt is recorded and `form` is `running`

#### Scenario: Start outside build
- **WHEN** a change in `review` starts a reopened unit
- **THEN** the result is `wrong-phase`

### Requirement: Clean worktree and unit trailer
`finish(unitId)` SHALL be refused, before any `Verify` run and without counting a round, checked in this order, with the refusals of `start` up to `unit-dropped`, then `unit-stuck`, `unit-not-running` for a unit without an open round (see "Derived unit status"), `dirty-worktree` when the unit worktree or the change worktree has uncommitted changes, `no-commits` when the unit worktree head is still the start sha (allowed in the two cases below), and `missing-trailer` when a non-merge commit on the first-parent chain from the start sha to the head lacks the trailer `Livespec-Unit: <change>/<unit>` or names another unit; that refusal SHALL name each such commit by short sha and the expected trailer. Merge commits SHALL be exempt, and commits a merge brings in SHALL NOT be checked or recorded as the unit's commits; a range holding only a merge (as after merging the change branch into the unit worktree to resolve a conflict) is not `no-commits`.

A finish whose unit worktree head is still the start sha SHALL be allowed when:
- the unit's latest finish receipt merged that head and its run in the change worktree could not run, so only the evidence is missing; or
- the unit has a green merged finish receipt for its current digest and none of its findings is open, so the round has nothing left to fix.

From there on such a finish SHALL be handled like any other: it runs `Verify`, and its receipt counts as a round. The rule SHALL be applied again when the finish is recorded (see "Finding opened during a finish").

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

### Requirement: Finish receipt and unit merge
After the finish checks pass, the service SHALL run `Verify` in the unit worktree. `cannot-run` SHALL be refused with `verify-cannot-run` and SHALL NOT count a round. A `green` unit run SHALL trigger the unit merge: merge the unit branch into the change branch (skipped when the unit head is already an ancestor of the change branch head, as after a merge whose receipt was never recorded; the receipt then records the unit head as its merge commit), run `Verify` in the change worktree, and remove the unit worktree when that run is green, unless the repository service refuses to (see "Worktree of a unit being fixed"). A merge commit stays on the change branch when the change run is red. The service SHALL record one finish receipt with the round number, the unit head sha, the unit's commits oldest first, the unit run (id, outcome, exit code, redacted output tail) and, when attempted, the merge result (merge commit sha, or the conflicting paths) and the change run. The receipt outcome SHALL be `green` only when the unit run, the merge and the change run are all green, and `red` otherwise. Receipts MUST NOT be changed or deleted.

#### Scenario: Green finish merges the unit
- **WHEN** running unit `form` with clean, trailered commits finishes with `Verify` exiting 0 in the unit worktree and in the change worktree
- **THEN** a green receipt is recorded, the change branch head is the merge commit `Merge unit add-login--form`, and the unit worktree is removed

#### Scenario: Merge conflict is a red round
- **WHEN** `form`'s green unit run is followed by a merge conflict on `x.ts`
- **THEN** a red receipt naming `x.ts` is recorded, the change branch is unchanged, and the unit worktree is kept

#### Scenario: Red finish
- **WHEN** `form`'s `Verify` exits 1 in the unit worktree at finish
- **THEN** a red receipt is recorded, no merge is attempted, and `form` is not done

### Requirement: Attempt events
Every finish receipt SHALL publish, after commit, `unit.attempt-finished` with the change id, the unit id, the round number within the unit's current budget (it restarts at 1 after a budget restart and does not restart when the digest changes) and the receipt outcome, all set by the application from its own records. A refused finish MUST publish no `unit.attempt-finished`.

#### Scenario: Rounds numbered from 1
- **WHEN** `form` finishes red and then green
- **THEN** two `unit.attempt-finished` events are published with rounds 1 and 2 and outcomes `red` and `green`

### Requirement: Fix-loop budget
Each unit SHALL have a budget of fix rounds equal to the pinned pack's `loops.fix_rounds`, or 5 when absent; one round is one finish receipt, whether it fixes a failed `Verify` or a review finding. When a finish uses the last round with a red receipt, the service SHALL raise one new Stuck request about the unit through the `UnitRequests` port and store its id on the unit in the transaction that records the receipt; when the request cannot be opened, the finish SHALL fail and record nothing, and it can be repeated. The unit SHALL then be `stuck`; its start and finish MUST be refused with `unit-stuck`. A finish with a green receipt SHALL raise none, also when the unit is stuck after it because a finding is still open. A unit can also become stuck without a finish, for example when a finding is opened on it or its contract changes after a green last round. In these cases the unit has no Stuck request, so a `start` or `finish` refused with `unit-stuck` SHALL raise the missing request and store its id in one transaction, only while the unit is still stuck and has none. A failure of that raise MUST be logged and MUST NOT replace the refusal, and the next refused call SHALL raise it again. When that Stuck request is answered `continue`, the budget SHALL restart from the next finish; any other answer or a withdrawal MUST keep the unit stuck, with no new request, until an approved amendment edits or drops it (see "Unit amendments") or its episode ends in another way (see "End of a stuck episode").

#### Scenario: Five red rounds raise Stuck
- **WHEN** a unit of a pack without `fix_rounds` finishes red five times
- **THEN** one Stuck request is raised for it, it is `stuck`, and a sixth `start` is refused with `unit-stuck`

#### Scenario: Continue restarts the budget
- **WHEN** the Stuck request is answered `continue` and the unit finishes red once more
- **THEN** the unit is not stuck and that receipt is round 1 of the new budget

#### Scenario: Last round is stored with its Stuck request
- **WHEN** a finish uses the last round and is red
- **THEN** the receipt, the Stuck request and its id on the unit are stored in one write, and the plan version rises by 1

#### Scenario: Failed Stuck request records no round
- **WHEN** a red finish uses the last round and opening the Stuck request fails
- **THEN** the finish fails, no receipt is recorded and the unit is still `running`; repeating the finish records the round and raises one Stuck request

#### Scenario: Failed receipt leaves no Stuck request
- **WHEN** a red finish uses the last round and storing the receipt fails
- **THEN** the finish fails and no Stuck request is stored

#### Scenario: Finding after a green last round raises Stuck on the next start
- **WHEN** in a change in `build` a unit finished green on its last round, a finding is then opened on it, and `start` is called twice
- **THEN** both calls are refused with `unit-stuck`, and one Stuck request is raised and its id stored on the unit

#### Scenario: Failed raise keeps the refusal
- **WHEN** that `start` is refused and raising the missing request fails
- **THEN** the result is `unit-stuck` and a warning with ids and a code is logged; a further `start`, with opening working again, raises the request and stores its id

#### Scenario: Green last round with its finding still open
- **WHEN** a fix round that uses the last round of the budget finishes green and merged while its finding is still open, and the finding is then closed
- **THEN** no Stuck request was raised, and the unit is `done`

#### Scenario: Contract changed after a green last round
- **WHEN** a unit is `done` after a green last round, an approved amendment gives it a new contract, and `start` is called twice
- **THEN** both calls are refused with `unit-stuck`, and one Stuck request is raised and its id stored on the unit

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

### Requirement: Every unit done before leaving build
For a phase of kind `build`, `review` or `ship`, the service SHALL report a `unit-not-done` issue for every unit not dropped whose status is not `done`, and a `unit-not-merged` issue for every done unit whose merge commit is not an ancestor of the change branch head. The composition SHALL bind these issues and the plan checks as one `PhaseExitCheck` of `nextPhase`.

#### Scenario: Build exit waits for every unit
- **WHEN** a change in `build` has `form` done and `api` running and calls `nextPhase`
- **THEN** the result is `phase-incomplete` listing `unit-not-done` for `api`

#### Scenario: Rewritten change branch is caught
- **WHEN** `form` is done and the change branch is reset to a commit before `form`'s merge commit
- **THEN** the build exit issues list `unit-not-merged` for `form`

### Requirement: Unit list read
`listUnits(changeId)` SHALL return, in one call, the plan (base, lock, version, budget) and every unit in plan order, dropped ones included, each with its contract, classification and proposer, digest and locked digest, status and reasons, current round and budget, every receipt, its base run outcome and pending amendment, plus the coverage matrix of the delta's requirements and scenarios with its gaps. It MUST make the same number of `UnitRepository` calls and call each foreign port at most once, whatever the number of units; an unknown change SHALL return an empty plan.

#### Scenario: One call, every unit
- **WHEN** a plan has 1 unit and then 20 units and `listUnits` is called each time
- **THEN** each unit carries its status, receipts and coverage, and both calls make the same number of repository queries and port calls

### Requirement: Units changed event
Every transaction that writes a change's units (plan write, approval with edits, lock, unlock, receipt with the Stuck request id it causes, amendment, missing Stuck request id, end of a stuck episode, budget restart) SHALL write in one transaction and increase the plan version by 1 and publish `units.changed` with the change id and the new version after commit. A refused command MUST NOT change the version or publish, except a `start` or `finish` refused with `unit-stuck` that raises the unit's missing Stuck request (see "Fix-loop budget").

#### Scenario: Write publishes the version
- **WHEN** a plan is written in `plan`, the change moves to `build` and a unit starts
- **THEN** three `units.changed` events with versions 1 (write), 2 (lock) and 3 (start) are published

#### Scenario: Missing Stuck request publishes once
- **WHEN** a `start` refused with `unit-stuck` raises the missing Stuck request, and `start` is called again
- **THEN** one `units.changed` event is published for the first call and none for the second

#### Scenario: End of an episode publishes once
- **WHEN** the finding of a stuck unit with a Stuck request is closed, and its reviews then change again
- **THEN** one `units.changed` event is published for the first change and none for the second

### Requirement: Unit reference items
The package SHALL provide an item source of kind `unit` for the reference index that handles `units.changed` and indexes every unit of the change (units are never deleted), read with one query, with the unit's own version, its name as title, its `Verify` and files as text, its state (`active` or `dropped`) and the open flag set while it is not dropped.

#### Scenario: Dropped unit is indexed closed
- **WHEN** an approved amendment drops unit `api`
- **THEN** the index has `api` with state `dropped` and the open flag false

#### Scenario: Many units, one query
- **WHEN** a plan of 1 unit and one of 20 units are indexed
- **THEN** both read the units with one query

#### Scenario: Only the changed unit gets a new version
- **WHEN** a plan of `form` and `api` is written again with only `form` changed
- **THEN** the index holds `form` at version 2 and `api` at version 1

### Requirement: Units persistence and tracing
Plans, units, receipts and amendments SHALL be stored in the shared SQLite database through the migration set `units`, with optimistic concurrency on the plan version (a plain command that loses the race is re-decided once; a start or finish re-decides its record up to 3 times without repeating its Verify runs or merge), and events SHALL be published only after commit. The `fakes` entry's in-memory repository and the SQLite repository SHALL pass the same repository contract suite. Every command and read SHALL run in a span `units.<name>` with `change.id` and, when known, `unit.id`; a refused command SHALL set `error.code`. Logs MUST carry ids and codes only, never a `Verify` command or its output.

#### Scenario: Restart keeps the evidence
- **WHEN** a unit finishes green, the store is closed and reopened by a new service
- **THEN** the plan, the lock, the unit and its receipts are read back unchanged

#### Scenario: Refused finish is traced
- **WHEN** `finish` is refused with `dirty-worktree`
- **THEN** the span `units.finish` has `change.id`, `unit.id` and `error.code` `dirty-worktree`

### Requirement: Missed request answers are applied
At app start the service SHALL apply every answer and withdrawal its event handler missed, for the Stuck requests stored on units that are not dropped and for the requests of pending amendments. It SHALL first end the stuck episodes that are over (see "End of a stuck episode"), then read the outcomes through the `RequestAnswers` port in one call and follow "Fix-loop budget" and "Unit amendments". Applying an outcome twice MUST change nothing the second time.

#### Scenario: Missed continue restarts the budget at the next start
- **WHEN** a unit is stuck, its Stuck request was answered `continue` while the service was not subscribed, and `resumeAnswers` runs
- **THEN** the unit is not stuck, its next finish is round 1, and it stores no Stuck request id

#### Scenario: Applying twice restarts once
- **WHEN** `resumeAnswers` runs twice after a missed `continue`
- **THEN** the plan version rises by 1 in total

#### Scenario: Missed amendment answers are applied
- **WHEN** one pending amendment was approved and another withdrawn while the service was not subscribed, and `resumeAnswers` runs
- **THEN** the first is applied, the second is rejected, and a new amendment of the second unit is accepted

#### Scenario: Stop, withdrawal and open requests change nothing
- **WHEN** three stuck units have Stuck requests answered `stop`, withdrawn and still open, and `resumeAnswers` runs
- **THEN** all three are still stuck with the same request ids and the plan version is unchanged

#### Scenario: Missed end of an episode
- **WHEN** a unit's Stuck request was answered `continue` and its finding was closed, both while the service was not subscribed, and `resumeAnswers` runs
- **THEN** the unit holds no Stuck request id and its budget is unchanged

#### Scenario: Answer of an earlier episode
- **WHEN** a unit's Stuck request is answered `continue` and the answer is not applied, its finding is then closed and the end of the episode is recorded, a new finding is opened, and `resumeAnswers` runs
- **THEN** the unit is still stuck, its budget is unchanged, and the next refused `start` raises a new Stuck request

### Requirement: Recovery skips what is not waiting
The recovery of missed request answers MUST NOT apply an outcome for a request that is still open or unknown, and MUST skip every request of a change whose stage is not `started` (not started or closed). Ending a stuck episode is not applying an outcome: it also withdraws an open request (see "End of a stuck episode").

#### Scenario: Closed change is left alone
- **WHEN** a stuck unit's request was answered `continue`, its change was then abandoned, and `resumeAnswers` runs
- **THEN** its plan version is unchanged

#### Scenario: Unknown request is skipped
- **WHEN** a stuck unit holds the id of a request the `RequestAnswers` port does not know, and `resumeAnswers` runs
- **THEN** the unit is still stuck, nothing is logged and no `units.resume` effect is stored

### Requirement: Failed request answers are retried
A failure to apply one outcome, in the event handler or at start, MUST NOT stop the others or the app start, and SHALL be logged with ids and a code. The service SHALL then leave one `units.resume` outbox effect outstanding, however many failures and app starts there are, which ends the episodes that are over, applies the missed outcomes again and checks the awaited messages about base runs (see "Message after the base runs"). A failure in an event handler or at start while that effect runs SHALL make it run once more. That effect fails while a check for ended episodes or for base runs or an outcome still fails, so the dispatcher retries it with backoff and reports it when the retries run out. A failure to read the awaited requests or their outcomes at start SHALL be handled the same way. The `RequestAnswers` port SHALL report each request it cannot read beside the outcomes it could read, so that those are still applied.

#### Scenario: Failed handler is applied without a restart
- **WHEN** the event handler of a `continue` answer fails, and the effects dispatcher then runs
- **THEN** a warning names the request, and the unit's budget has restarted

#### Scenario: One failing answer does not stop the others
- **WHEN** two units have missed `continue` answers, applying the first fails, and `resumeAnswers` runs
- **THEN** the call succeeds, the second unit's budget has restarted, and one `units.resume` effect is pending; once the failure is gone and the dispatcher runs, the first has restarted too

#### Scenario: Unreadable outcomes do not stop the start
- **WHEN** reading the outcomes fails once and `resumeAnswers` runs with a missed `continue` answer
- **THEN** the call succeeds, a warning with a code is logged and one `units.resume` effect is pending; after the dispatcher runs, the budget has restarted

#### Scenario: One unreadable request does not stop the others
- **WHEN** two units have missed `continue` answers, the first request cannot be read, and `resumeAnswers` runs
- **THEN** the second unit's budget has restarted, one warning names the first request, and one `units.resume` effect is pending; once the request is readable and the dispatcher runs, the first has restarted too

#### Scenario: Repeated starts add no effect
- **WHEN** `resumeAnswers` runs three times while one request cannot be read, also after the effect has failed for good
- **THEN** one `units.resume` effect is stored and it is pending

#### Scenario: Failure while the effect runs
- **WHEN** the event handler of a `continue` answer fails while the `units.resume` effect runs, after that effect has read the outcomes
- **THEN** the effect runs again and the unit's budget has restarted

### Requirement: Finish of a changed contract
When the unit's digest at the time a finish would be recorded differs from the digest its `Verify` ran for, the finish SHALL be refused with `unit-changed`, recording no receipt and counting no round. A merge already made stays on the change branch.

#### Scenario: Amendment approved during a finish
- **WHEN** an amendment giving `form` a new `Verify` is approved while `form`'s finish runs the old one, which exits 0
- **THEN** the finish is refused with `unit-changed`, no receipt is recorded and `form` is not `done`

### Requirement: Worktree of a unit being fixed
The cleanup of worktrees left behind by done units MUST NOT remove the worktree or the branch of a unit that has a start receipt after its last finish receipt, whatever its status. This includes a `done` unit whose start receipt is for another contract than its current one. A worktree that the repository service refuses to remove, for example because of an initialised submodule, SHALL stay with its branch, be logged as a warning with ids and a code only, and MUST NOT fail the command, neither here nor after a green finish.

#### Scenario: Finding closed during its fix
- **WHEN** a merged unit is reopened by a finding, started again and has a new commit, the finding is closed, and another unit of the change is then started
- **THEN** the unit's worktree and branch still exist and hold that commit

#### Scenario: Leftover worktree is still removed
- **WHEN** a unit is done, its last receipt is its green finish and its worktree still exists, and another unit is started
- **THEN** that worktree and its branch are removed

#### Scenario: Contract changed back during a round
- **WHEN** a merged unit's contract is changed, the unit is started, its contract is changed back so that it is `done` again, and another unit of the change is then started
- **THEN** the unit's worktree and branch still exist

#### Scenario: Worktree with a submodule is kept
- **WHEN** running unit `form` has an initialised submodule in its worktree and finishes green
- **THEN** the green receipt is recorded, `form` is `done`, its worktree and branch still exist and one warning names the unit

### Requirement: Cancelled evidence commands
A start or finish whose caller cancels it before its receipt is stored SHALL be refused with `cancelled`, recording no receipt, counting no round and raising no Stuck request, whichever run was cancelled.

#### Scenario: Cancelled after the merge
- **WHEN** a finish is cancelled while `Verify` runs in the change worktree, and `finish` is then called again with `Verify` exiting 0
- **THEN** the first result is `cancelled` with no receipt, and the second records one green receipt for the same round

### Requirement: End of a stuck episode
A stuck episode SHALL last from the moment a unit is `stuck` until it is no longer `stuck` or is dropped. When the service finds that a unit holding a Stuck request id is no longer `stuck`, or drops that unit, it SHALL remove the request id from the unit and, in the same transaction, withdraw the request when it is still open, with a reason that says whether the unit is no longer stuck or was dropped.

#### Scenario: Another open finding keeps the request
- **WHEN** a stuck unit with an open Stuck request has two open findings and one of them is closed
- **THEN** the request is still open and the unit still holds its id

#### Scenario: Finding closed while the request is raised
- **WHEN** the finding of a stuck unit is closed after a refused `start` read the reviews and before its Stuck request is stored
- **THEN** after the call the request is withdrawn and the unit holds no id

#### Scenario: Stuck unit left out of a rewritten plan
- **WHEN** a change returns to `plan` and the plan is written without a stuck unit whose Stuck request is open
- **THEN** the unit is dropped and holds no id, and the request is withdrawn with the reason that the unit was dropped

### Requirement: Check for ended stuck episodes
The service SHALL check the units of a started change for ended episodes after every change of its reviews or units, and at app start when a unit that is not dropped holds a Stuck request. Each unit SHALL be checked on its own, so that a failure for one does not hold back another. A failed check SHALL be logged and retried as "Failed request answers are retried" says; that effect need not retry the check of a dropped unit, which SHALL be repeated at the next change of the reviews or units.

#### Scenario: Failed check is retried
- **WHEN** the finding of a stuck unit is closed, reading the limits fails during the check, and the effects dispatcher then runs
- **THEN** a warning with ids and a code is logged, the request is withdrawn and the unit holds no id

### Requirement: New stuck episode
A unit that is stuck again and holds no request SHALL get a new one, raised as "Fix-loop budget" says. A unit stuck again before the end of its episode was recorded keeps its request, and an answer to it applies as before, unless an applied amendment removed it (see "Unit amendments"). An answer to a request the unit no longer holds MUST NOT change the unit. An answer `continue` that finds the unit not stuck SHALL end the episode and MUST NOT restart the budget.

#### Scenario: Unit stuck again gets a new request
- **WHEN** a unit finished green on its last round, a finding is opened on it, a refused `start` raises its Stuck request, the finding is closed, a new finding is opened and `start` is called again
- **THEN** the first request is withdrawn with a reason, exactly one Stuck request of the unit is open, and answering it `continue` restarts the budget

#### Scenario: Stuck again after stop
- **WHEN** the Stuck request of such a unit is answered `stop`, its finding is closed, a new finding is opened and `start` is called
- **THEN** the `start` is refused with `unit-stuck` and a new Stuck request is raised

#### Scenario: Unit that stays stuck is not asked again
- **WHEN** one unit's Stuck request is answered `stop` and another unit's is withdrawn, both units stay stuck, their reviews change, and `start` is called on both
- **THEN** both calls are refused with `unit-stuck`, no request is raised, and both units keep their request ids

#### Scenario: Continue for a unit that is not stuck
- **WHEN** a unit's finding was closed but the end of its episode was not recorded, and its Stuck request is answered `continue`
- **THEN** the unit holds no Stuck request id and its budget is unchanged

### Requirement: Start of a changed contract
When the unit's digest at the time a start would be recorded differs from the digest its `Verify` ran for, the start SHALL be refused with `unit-changed`, recording no receipt.

#### Scenario: Amendment approved during a start
- **WHEN** an amendment giving `form` a new `Verify` is approved while `form`'s start runs the old one, whether that exits 0 or 1
- **THEN** the start is refused with `unit-changed`, no start receipt is recorded, and the next start runs the new `Verify` as a first start

### Requirement: Finding opened during a finish
A finish SHALL be recorded from the review facts read after its last `Verify` run. When the unit head is still the start sha, the finish merged nothing new, and neither case that "Clean worktree and unit trailer" allows holds any more, it SHALL be refused with `no-commits`, recording no receipt and counting no round; a unit run that could not run is refused with `verify-cannot-run` first. Any other finish SHALL be recorded.

#### Scenario: Round without a commit
- **WHEN** a merged unit is reopened by a finding and started, the finding is closed, `finish` is called without a new commit, and a new finding is opened on the unit while `Verify` runs
- **THEN** the finish is refused with `no-commits`, no receipt is recorded, no round is counted and the unit is `running`

#### Scenario: Round with a commit
- **WHEN** the same happens to a finish with a new commit and `Verify` exits 0
- **THEN** a green receipt is recorded and the unit is `reopened`

#### Scenario: Last round with a commit
- **WHEN** the same happens to a finish with a new commit on the last round of the budget, and `start` is then called
- **THEN** the green receipt is recorded, the finish raises no Stuck request, and the refused `start` raises exactly one

#### Scenario: Earlier commit merged without a new one
- **WHEN** a fix round of a merged unit finished red with a commit, its finding is closed, the next round finishes without a new commit while `Verify` exits 0, so that the earlier commit is merged, and a new finding is opened while `Verify` runs
- **THEN** the round is recorded with its merge and the unit is `reopened`

### Requirement: Versions of a unit and of the plan
Each unit SHALL have a version that starts at 1 and rises by 1 with every write that changes its contract, its classification or its dropped state. A receipt, a lock, a budget, a Stuck request or a write that changes only other units MUST NOT change it; when a plan with another number of units gives a unit another build mode, its classification changed. The plan SHALL have a revision and the time of its last revision; the revision rises by 1 with every write that raises the version of a unit, adds one, changes their order or moves the plan's base. Plans and units stored before this rule SHALL start at the plan's version of that time.

#### Scenario: Receipt of another unit
- **WHEN** a request cites unit `U3`, a receipt of `U1` is recorded, and the request is answered with the content version read before
- **THEN** `U3` has the same version in the index and the answer is accepted

#### Scenario: Amendment of the cited unit
- **WHEN** a request cites unit `U3`, an approved amendment edits `U3`, and the request is answered with the content version read before
- **THEN** the version of `U3` rose and the result is `stale`

#### Scenario: Same plan written again
- **WHEN** the same plan is written twice on the same base and the advisor would now answer otherwise
- **THEN** the advisor was not asked again, and neither a unit's version nor the plan's revision changed

#### Scenario: Stored before the versions
- **WHEN** a database whose plan is at version 7 is migrated and a request that cites its unit at version 5 is read
- **THEN** the unit is at version 7 and the request can be answered

### Requirement: Conditions of the Plan gate
`preparePlanGate(changeId)` SHALL answer whether the plan can be put to the user. It SHALL report `no-plan` without a stored plan, and otherwise every issue of the checks the current plan phase names, those of `size-limits` as waivable and all others as failing. It SHALL first start the base run of every unit not dropped whose run is missing or could not run, when the phase names `verify-red-on-base`, and say whether a message follows (see "Message after the base runs"). The gate can be requested when no failing issue is left.

#### Scenario: Failing and waivable issues
- **WHEN** the plan has nine units and a coverage gap, and the phase names every check
- **THEN** `coverage-gap` is failing and `too-many-units` is waivable

#### Scenario: Runs are started again
- **WHEN** the base run of `form` timed out and the conditions are asked for
- **THEN** a new run of `form` was started, `base-run-pending` is failing and a message follows

#### Scenario: Check the phase does not name
- **WHEN** the phase names only `units-format` and the plan has a coverage gap
- **THEN** there is no issue and no run was started

### Requirement: Approval of a plan
The package SHALL export the preparation of a plan's approval inside a caller's unit of work, reading and writing only through it. It SHALL refuse, checked in this order: when the change is no longer in the phase and iteration of the gate or is closed; `no-plan`; any failing issue of "Conditions of the Plan gate", without starting a run; and `invalid-edits` for an edit that is malformed, names no unit of the plan, or leaves out a tag inferred from the unit's files. A paused change MUST NOT refuse it. Otherwise it SHALL answer one line per changed field and the write that applies the edits: difficulty, tags and build mode replace those of the unit, an edited build mode is by `user`, and the revision has the time of the approval. Edits equal to the stored values change nothing.

#### Scenario: Edits are stored with the approval
- **WHEN** the approval is prepared with unit `api` edited from `medium`, `inline` by `rules` to `high`, `subagent`, and applied
- **THEN** `api` has both values with the build mode by `user`, its digest is unchanged, and the lines name `api`, `Difficulty: high` and `Build mode: subagent`

#### Scenario: Gap that came later
- **WHEN** a unit that covered a scenario is rewritten after the gate was requested and the approval is prepared
- **THEN** it is refused naming the requirement and the scenario, and nothing is written

#### Scenario: Inferred tag left out
- **WHEN** an edit of a unit with the file `web/Button.svelte` has the tags `backend` only
- **THEN** the refusal is `invalid-edits` naming `frontend`

#### Scenario: Change left the phase
- **WHEN** the approval of a gate of `plan` iteration 1 is prepared while the change is in `define` iteration 2
- **THEN** it is refused and nothing is written

#### Scenario: Size limit is waived
- **WHEN** the plan has nine units and no failing issue
- **THEN** the approval is not refused

### Requirement: Plan closed by its approval
Once the gate of the current plan phase iteration is approved, `writePlan` MUST be refused with `gate-approved`. The approval and the phase SHALL be read in the transaction of the write, so that an approval or a phase move stored meanwhile is not missed. A return to the phase opens the plan again in the new iteration.

#### Scenario: Plan written after the approval
- **WHEN** the Plan gate of `plan` iteration 1 is approved and the plan is written
- **THEN** the result is `gate-approved` and the plan is unchanged

#### Scenario: Approved during the write
- **WHEN** the gate is approved after `writePlan` read the change and before it stores the plan
- **THEN** the result is `gate-approved` and the approved plan is stored

#### Scenario: Left during the write
- **WHEN** the change moves to `build` after `writePlan` read it and before it stores the plan
- **THEN** the result is `wrong-phase` and the plan is unchanged

#### Scenario: New iteration
- **WHEN** the change returns to `plan` after the approval and writes the plan
- **THEN** the write succeeds

### Requirement: Reasons to ask for the Plan gate
`planReview(changeId)` SHALL name why the plan of a change in a phase of kind `plan` needs the user, derived on read: `too-many-units` and `too-many-capabilities` when the phase names `size-limits` and that check would report them (see "Size limits"), `security` with the names of the units not dropped that are tagged `security-review`, and `data` with those tagged `data`. Without a plan or outside such a phase it SHALL name nothing.

#### Scenario: Security and migration units
- **WHEN** unit `auth` is tagged `security-review` and unit `store` has the file `db/migrations/002.ts`
- **THEN** the reasons are `security` with `auth` and `data` with `store`

#### Scenario: Plain plan
- **WHEN** a plan of two units has neither tag and exceeds no limit
- **THEN** there is no reason

#### Scenario: Nine units without a delta
- **WHEN** a change without a spec delta has nine units with neither tag
- **THEN** there is no reason

#### Scenario: Dropped unit
- **WHEN** the only unit tagged `data` is dropped
- **THEN** there is no reason

### Requirement: Message after the base runs
`writePlan` and `preparePlanGate` SHALL answer, per unit not dropped, the state of its base run (ended with outcome and reason, running, or not started) and whether a message follows. A message follows exactly when a run was still going when the command ended. It SHALL be one `signal` Input to the change's main session, sent after the last run of the plan has ended and stored in the transaction that finds this out, naming per unit the outcome and the reason of a run that could not run, and no output or command. A plan written meanwhile, or a change that left the plan phase, SHALL make an earlier message obsolete. A failed check for running runs SHALL be tried again by the effect of "Failed request answers are retried", without another run ending. A failed send SHALL be retried and MUST NOT add a second message.

#### Scenario: One message for all units
- **WHEN** a plan of `form` and `api` is written, the run of `form` ends `red` and then that of `api` cannot run because it timed out
- **THEN** the answer said that a message follows, and after the second run the main session receives one `signal` naming `form` red and `api` timed out

#### Scenario: Known results send no message
- **WHEN** the plan is written again with the same commands on the same base
- **THEN** the answer holds both results and says that no message follows, and none is sent

#### Scenario: Run that cannot start
- **WHEN** no base run can be started
- **THEN** the answer says `not started` for each unit and that no message follows

#### Scenario: Runs end before the answer
- **WHEN** every run ends while the command still starts the others
- **THEN** the answer holds every result, no message follows and none is sent

#### Scenario: Plan replaced while it runs
- **WHEN** the plan is written again with another command before the runs of the first have ended
- **THEN** one message is sent, for the second plan

#### Scenario: Check fails once
- **WHEN** the last run ends and reading the runs fails at that moment, and the effects then run
- **THEN** the message is sent once

#### Scenario: Send fails once
- **WHEN** the Input cannot be stored at the first attempt
- **THEN** the message is sent once by the retry

### Requirement: Base runs cut by a stop
At app start, after the runner has closed the interrupted runs, every awaited message whose plan has no running run SHALL be sent.

#### Scenario: Stop while a run is going
- **WHEN** the app stops while the run of `form` is going, and starts again
- **THEN** the main session receives one message saying that the run of `form` was cancelled

#### Scenario: Stop before the runs started
- **WHEN** the app stops after the plan was stored and before its runs were started, and starts again
- **THEN** the main session receives one message saying `not started`, and requesting the gate starts the runs

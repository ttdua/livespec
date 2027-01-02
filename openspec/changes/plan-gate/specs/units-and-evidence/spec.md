## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Units package
The repository SHALL contain the workspace package `@livespec/units` at `packages/units`, following the workspace package conventions, with a root entry (domain types and decisions, service, ports, migrations, SQLite repository, item source), `@livespec/units/edits` (the edits of a classification, without storage), `@livespec/units/fakes` (in-memory repository and a fake of every port) and `@livespec/units/testing` (repository contract suite). Its runtime dependencies MUST be only `@livespec/contracts`, `@livespec/references` (for the item source types), `@livespec/store`, `kysely` and `valibot`; it MUST NOT import `@livespec/changes`, `@livespec/requests`, `@livespec/repo-git`, `@livespec/decider` or `@livespec/di`. Modules under `packages/units/src/domain/` MUST import only `@livespec/contracts` and other domain modules, and MUST NOT read the clock, generate ids or random values, hash, or call Bun or process APIs. Repository tests MUST enforce both rules.

#### Scenario: Entries resolve
- **WHEN** the repository tests import the root, `edits`, `fakes` and `testing` entries
- **THEN** each import succeeds and the package declares no runtime dependency outside the five allowed, and the module graph of `edits` holds neither `kysely` nor `@livespec/store`

#### Scenario: Domain stays pure
- **WHEN** the repository guard scans `packages/units/src/domain/`
- **THEN** it finds no other import and no use of `Date.now()`, `new Date()`, `Math.random()`, `crypto.`, `Bun.` or `process.`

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

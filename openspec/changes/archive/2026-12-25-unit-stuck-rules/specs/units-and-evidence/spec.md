## ADDED Requirements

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

## MODIFIED Requirements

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

### Requirement: Units changed event
Every transaction that writes a change's units (plan write, classification edit, lock, unlock, receipt with the Stuck request id it causes, amendment, missing Stuck request id, end of a stuck episode, budget restart) SHALL write in one transaction and increase the plan version by 1 and publish `units.changed` with the change id and the new version after commit. A refused command MUST NOT change the version or publish, except a `start` or `finish` refused with `unit-stuck` that raises the unit's missing Stuck request (see "Fix-loop budget").

#### Scenario: Write publishes the version
- **WHEN** a plan is written in `plan`, the change moves to `build` and a unit starts
- **THEN** three `units.changed` events with versions 1 (write), 2 (lock) and 3 (start) are published

#### Scenario: Missing Stuck request publishes once
- **WHEN** a `start` refused with `unit-stuck` raises the missing Stuck request, and `start` is called again
- **THEN** one `units.changed` event is published for the first call and none for the second

#### Scenario: End of an episode publishes once
- **WHEN** the finding of a stuck unit with a Stuck request is closed, and its reviews then change again
- **THEN** one `units.changed` event is published for the first change and none for the second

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
A failure to apply one outcome, in the event handler or at start, MUST NOT stop the others or the app start, and SHALL be logged with ids and a code. The service SHALL then leave one `units.resume` outbox effect outstanding, however many failures and app starts there are, which ends the episodes that are over and applies the missed outcomes again. A failure in an event handler or at start while that effect runs SHALL make it run once more. That effect fails while a check for ended episodes or an outcome still fails, so the dispatcher retries it with backoff and reports it when the retries run out. A failure to read the awaited requests or their outcomes at start SHALL be handled the same way. The `RequestAnswers` port SHALL report each request it cannot read beside the outcomes it could read, so that those are still applied.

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

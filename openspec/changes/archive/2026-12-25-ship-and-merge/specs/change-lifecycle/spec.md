## ADDED Requirements

### Requirement: Merge issues read
`mergeIssues` SHALL return every failing exit condition that recording a merge of the change would report, evaluated the same way and changing nothing. It MUST be refused with `not-in-ship-phase` in the states in which recording a merge is.

#### Scenario: Issues without a write
- **WHEN** a change in `ship` has no approved Ship gate and one unmerged dependency, and its merge issues are read
- **THEN** both are listed, the timeline has no new row and no event is published

#### Scenario: Nothing blocks
- **WHEN** a change in `ship` has an approved gate and no other failing condition
- **THEN** the list is empty

#### Scenario: Change outside ship
- **WHEN** the merge issues of a change in `build` are read
- **THEN** the result is `not-in-ship-phase`

## MODIFIED Requirements

### Requirement: Merge recorded
Recording a merge SHALL take the change and the merge commit sha, and SHALL be refused with `not-in-ship-phase` unless the change is started, open and in a phase of kind `ship`, and with `phase-incomplete` listing every failing exit condition of that phase (its gate under "Gates on phase exit", its exit checks and the dependency rule of "Dependency block before build") as `nextPhase` evaluates them. It SHALL close the change as `merged` with the sha and time, record a `merged` row and publish `change.merged`; after commit the main session SHALL be closed through `MainSessions.close`. In the same transaction, the change's spec delta SHALL become new doc versions and the work that follows a merge SHALL be stored, through the `ChangeClosing` port; when the port refuses the delta, the result MUST be `phase-incomplete` listing its issues and nothing is stored. Dependents SHALL see the dependency as satisfied from then on.

#### Scenario: Merge needs the Ship gate
- **WHEN** a change in its `ship` phase (gate `human`) without an approved Ship gate is recorded merged
- **THEN** the result is `phase-incomplete` listing the missing gate approval and the change stays open

#### Scenario: Merge satisfies dependents
- **WHEN** change A in its `ship` phase with an approved Ship gate is recorded merged at sha `abc`, and change B (not started) depends only on A
- **THEN** A is `done`, `change.merged` with `abc` is published and B's status is `ready`

#### Scenario: Merge and doc versions commit together
- **WHEN** storing the merged change fails after its delta was applied
- **THEN** the change is still open, its delta is unchanged, no doc version was created and no event is published

#### Scenario: Refused delta keeps the change open
- **WHEN** the closing port refuses the delta with a conflict
- **THEN** the result is `phase-incomplete` listing it and the change stays open

### Requirement: Abandon
Abandoning a change that is not started or is started and open SHALL close it as `abandoned` with the time, record an `abandoned` row and publish `change.abandoned`; after commit the main session, when there is one, SHALL be closed through `MainSessions.close`. In the same transaction, the change's draft delta SHALL be discarded, releasing its spec locks, and the work that follows an abandon SHALL be stored, through the `ChangeClosing` port. Abandoning a closed change MUST be refused with `change-closed`, and abandoning a change while its merge is being completed with `merge-in-progress`. The abandoned change's name MUST stay taken, and a change that depends on it SHALL stay blocked with reason `dependency-abandoned`.

#### Scenario: Abandoned name stays taken
- **WHEN** change `add-login` is abandoned and a change is created with base `add-login`
- **THEN** the new change is named `add-login-2`

#### Scenario: Dependent of an abandoned change
- **WHEN** change B depends on change A and A is abandoned
- **THEN** B's status is `blocked` with reason `dependency-abandoned` naming A

#### Scenario: Abandon releases spec locks
- **WHEN** change A holds the lock of a requirement and is abandoned, and change B then writes that requirement
- **THEN** B's write succeeds and A's delta is empty

#### Scenario: Abandon during a merge
- **WHEN** the user abandons a change whose pull request was merged and whose main clone cannot be fast-forwarded
- **THEN** the result is `merge-in-progress` and the change stays open

### Requirement: Return to an earlier phase
`returnToPhase` SHALL take a target phase id and a non-empty reason, and SHALL move a started, open, not paused change back to the target phase at its next iteration number. It MUST be refused with `invalid-return-target` when the target is not a phase of the pinned flow or is not before the current phase, with `invalid-change` when the reason is empty, with `not-started`, `change-closed` or `change-paused` in those states, and with `merge-in-progress` while the merge of the change is being completed. A return SHALL record a `phase-returned` row with the iteration and reason, bump the board version, and publish `change.phase-returned` followed by `change.phase-entered`. Gate approvals of earlier iterations MUST NOT count for the phases entered again.

#### Scenario: Back to any earlier phase
- **WHEN** a change in `review` returns to `plan` with reason `U3 needs a new unit`
- **THEN** it is in `plan` iteration 2, the timeline has a `phase-returned` row with that reason, and both events are published

#### Scenario: Forward or same phase is refused
- **WHEN** a change in `plan` returns to `plan` and then to `ship`
- **THEN** both results are `invalid-return-target` and the change is still in `plan`

#### Scenario: Return during a merge
- **WHEN** a change whose pull request was merged and whose main clone cannot be fast-forwarded returns to `build`
- **THEN** the result is `merge-in-progress` and the change stays in `ship`

### Requirement: Change iterations cap
A return to a phase of kind `specify` after a phase of kind `plan` was left in the change SHALL count as one change iteration. The cap SHALL be the pinned flow's `loops.change_iterations`, or 3 when the pack does not set it. A return that would exceed the cap SHALL NOT be refused and SHALL NOT move the change: it SHALL succeed with outcome `stuck-raised` and the request id, after raising one Stuck request through the `StuckRaiser` port (idempotent per change and iteration count) and recording a `stuck-raised` row in the same transaction, so that either both are stored or neither is; a repeated over-cap return while that request is pending SHALL return the same request id and record no row. When the `stuck-raised` row exists without a request, the over-cap return SHALL open the request and record no second row. `returnToPhase` SHALL accept an optional `stuckRequestId`: when the `StuckRequests` port reports that request answered with an option that allows the return, the change SHALL move and its change-iteration count SHALL restart at 1 (choosing an option restarts the budget); when the request is unanswered, dismissed or answered otherwise, the result SHALL be `stuck-not-allowing` and nothing changes. A `stuckRequestId` given while the return is within the cap SHALL be ignored.

#### Scenario: The cap raises Stuck
- **WHEN** a change of a pack without `change_iterations` has returned from `build` to `define` three times and returns a fourth time
- **THEN** the result is `stuck-raised` with a request id, the change does not move, the timeline has a `stuck-raised` row and the Stuck requests fake received one request for it

#### Scenario: An allowing answer moves past the cap
- **WHEN** the same return is called with the Stuck request id and the fake reports it as allowing
- **THEN** the change is in `define` at its next iteration and its change-iteration count is 1

#### Scenario: An unanswered Stuck request does not move
- **WHEN** the same return is called with the Stuck request id and the fake reports it unanswered
- **THEN** the result is `stuck-not-allowing` and the change does not move

#### Scenario: Failed row leaves no Stuck request
- **WHEN** a return exceeds the cap and storing its `stuck-raised` row fails
- **THEN** the command fails, no Stuck request is stored and no event is published

#### Scenario: Failed Stuck request leaves no row
- **WHEN** a return exceeds the cap and opening the Stuck request fails
- **THEN** the command fails, the timeline has no `stuck-raised` row and no event is published

#### Scenario: Row without a request gets its request
- **WHEN** a change has a `stuck-raised` row but no Stuck request, and the over-cap return is repeated
- **THEN** the result is `stuck-raised` with the id of a stored request, and no second row is recorded

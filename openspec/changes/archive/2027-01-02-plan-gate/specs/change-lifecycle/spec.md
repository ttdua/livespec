## ADDED Requirements

### Requirement: Messages that wake the main agent
A command that ends a wait of a change's main agent SHALL store one message with its writes, in the same transaction, as an outbox effect. The effect SHALL enqueue it without an effort trigger for the main session the change has when it runs, once per cause: the message of a Resume as an `instruction`, because the user asked for it, and that of a merged dependency as a `signal`, which starts an idle session but does not end its wait after an interrupt; a failure other than a missing session SHALL fail the effect so that it is retried. Before sending, the effect SHALL read the change and send nothing when the change is closed or paused, or when the cause no longer holds.

#### Scenario: Message survives a stop
- **WHEN** a change is resumed, the app stops before the effect ran, and starts again
- **THEN** the main session receives the message once

#### Scenario: Interrupted agent is not woken by a merge
- **WHEN** the user interrupts the main agent of a change that waits for a dependency, and the dependency is merged
- **THEN** the agent starts no turn until the user writes to it, and then receives both messages

#### Scenario: Session replaced meanwhile
- **WHEN** the main session is replaced after the change was resumed and before the effect runs
- **THEN** the successor receives the message and the earlier session none

### Requirement: Merged dependency wakes the waiting change
Recording a merge SHALL store a message for every started, open change of the project that depends on the merged change, recorded a `dependency-wait` row in its current phase iteration and has no other unmerged dependency. The text SHALL name the merged change, say that no dependency blocks any more and that a refused `next_phase` can be called again. A paused change SHALL be told by its Resume instead.

#### Scenario: Last dependency is merged
- **WHEN** `nextPhase` of change B was refused because A and C are not merged, A is merged and then C
- **THEN** B's main session receives no message after A and one after C

#### Scenario: Change that did not try to move
- **WHEN** change B depends on A, is in `define`, and A is merged
- **THEN** no message is stored for B

#### Scenario: Merged while the move is refused
- **WHEN** `nextPhase` of B has read that A is not merged, and A is merged before the move is stored
- **THEN** B moves, or its refusal is recorded before the merge and B receives one message

## MODIFIED Requirements

### Requirement: Next phase
`nextPhase` SHALL move a started, open, not paused change exactly one phase forward in its pinned flow; it takes no target phase. It SHALL be refused with `not-started`, `change-closed` or `change-paused` in those states, and with `last-phase` in the flow's last phase. Otherwise it SHALL evaluate every exit condition of the current phase and, when any fails, refuse with `phase-incomplete` whose `details.issues` lists every failing condition (source, code, message and the subject when there is one) and change nothing. The spec delta, the unmerged dependencies and the revision of the plan SHALL be read again in the transaction of the move; in a phase of kind `plan`, a plan that was revised since the conditions were evaluated SHALL be a failing condition `plan-changed`. When all hold it SHALL enter the next phase at its next iteration number (1 when never entered), record a `phase-entered` row and the board version bump, publish `change.phase-entered`, and withdraw every open gate of the change in the same transaction.

#### Scenario: Moves exactly one phase
- **WHEN** a change in `plan` with every exit condition met calls `nextPhase`
- **THEN** it is in `build` iteration 1 and not in any later phase

#### Scenario: Every missing condition is listed
- **WHEN** a change in `review` has two open findings reported by an exit check and calls `nextPhase`
- **THEN** the result is `phase-incomplete` listing both findings and the change is still in `review`

#### Scenario: Paused change cannot move
- **WHEN** a paused change calls `nextPhase`
- **THEN** the result is `change-paused`

#### Scenario: Last phase
- **WHEN** a change in `ship`, the flow's last phase, calls `nextPhase`
- **THEN** the result is `last-phase` and the change is unchanged

#### Scenario: Plan written during the move
- **WHEN** a change in `plan` whose gate is not required calls `nextPhase`, and the plan is written after its checks were evaluated and before the move is stored
- **THEN** the result is `phase-incomplete` listing `plan-changed` and the change is in `plan`

#### Scenario: Gate not needed any more
- **WHEN** a change has an open Define gate, its spec delta is emptied, and it moves to `plan`
- **THEN** the Define gate is withdrawn

### Requirement: Return to an earlier phase
`returnToPhase` SHALL take a target phase id and a non-empty reason, and SHALL move a started, open, not paused change back to the target phase at its next iteration number. It MUST be refused with `invalid-return-target` when the target is not a phase of the pinned flow or is not before the current phase, with `invalid-change` when the reason is empty, with `not-started`, `change-closed` or `change-paused` in those states, and with `merge-in-progress` while the merge of the change is being completed. A return SHALL record a `phase-returned` row with the iteration and reason, bump the board version, publish `change.phase-returned` followed by `change.phase-entered`, and withdraw every open gate of the change in the same transaction. Gate approvals of earlier iterations MUST NOT count for the phases entered again.

#### Scenario: Back to any earlier phase
- **WHEN** a change in `review` returns to `plan` with reason `U3 needs a new unit`
- **THEN** it is in `plan` iteration 2, the timeline has a `phase-returned` row with that reason, and both events are published

#### Scenario: Forward or same phase is refused
- **WHEN** a change in `plan` returns to `plan` and then to `ship`
- **THEN** both results are `invalid-return-target` and the change is still in `plan`

#### Scenario: Return during a merge
- **WHEN** a change whose pull request was merged and whose main clone cannot be fast-forwarded returns to `build`
- **THEN** the result is `merge-in-progress` and the change stays in `ship`

#### Scenario: Open gate of the phase that is left
- **WHEN** a change in `plan` with an open Plan gate returns to `define`
- **THEN** the gate is withdrawn with a reason naming the return, it is not listed as waiting, and an approval of it is `request-closed`

#### Scenario: Return that does not move
- **WHEN** a return over the iterations cap ends with `stuck-raised` while a gate is open
- **THEN** the gate is still open

### Requirement: Pause and Resume
Pausing a started, open change SHALL set its paused flag, record a `paused` row and publish `change.paused`; resuming SHALL clear it, record a `resumed` row and publish `change.resumed`. Pausing a paused change or resuming a running one SHALL succeed and record nothing. Pausing or resuming a change that is not started or is closed MUST be refused with `not-started` or `change-closed`. Pausing MUST NOT stop or interrupt the main session. Resuming a paused change SHALL store one message to its main agent that says the change was resumed, to read its status and to call a `next_phase` again that a dependency had held (see "Messages that wake the main agent").

#### Scenario: Pause and resume
- **WHEN** a started change is paused and then resumed
- **THEN** it is paused after the first call and not after the second, and `change.paused` then `change.resumed` are published

#### Scenario: Pausing twice records once
- **WHEN** a started change is paused twice
- **THEN** both calls succeed and one `paused` row and one event exist

#### Scenario: Resume wakes the main agent
- **WHEN** a paused change whose main session is idle is resumed and the effects run
- **THEN** its main session received one `instruction` saying that the change was resumed

#### Scenario: Paused again before the message
- **WHEN** a change is resumed and paused again before the effect runs
- **THEN** no message is sent, and the next Resume sends one

#### Scenario: Resuming a running change
- **WHEN** a change that is not paused is resumed
- **THEN** no message is stored

### Requirement: Change iterations cap
A return to a phase of kind `specify` after a phase of kind `plan` was left in the change SHALL count as one change iteration. The cap SHALL be the pinned flow's `loops.change_iterations`, or 3 when the pack does not set it. A return that would exceed the cap SHALL NOT be refused and SHALL NOT move the change: it SHALL succeed with outcome `stuck-raised` and the request id, after raising one Stuck request through the `StuckRaiser` port (one open request per change and iteration count) and recording a `stuck-raised` row in the same transaction, so that either both are stored or neither is; a repeated over-cap return while that request is pending SHALL return the same request id and record no row. When the `stuck-raised` row exists without a request, the over-cap return SHALL open the request and record no second row. When the `StuckRequests` port reports the newest request of this cap answered with an option that allows the return, the change SHALL move and its change-iteration count SHALL restart at 1 (choosing an option restarts the budget), whether or not the call names the request; each such answer allows one return. When it was answered otherwise or withdrawn, a call that names no request SHALL raise a new request with the reason of the call and record a new `stuck-raised` row. `returnToPhase` SHALL accept an optional `stuckRequestId`: when it is not the newest request of this cap, or that one is unanswered, dismissed or answered otherwise, the result SHALL be `stuck-not-allowing` and nothing changes. A `stuckRequestId` given while the return is within the cap SHALL be ignored.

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

#### Scenario: Allowed return without the id
- **WHEN** the Stuck request is answered `continue` and the return is called without a request id
- **THEN** the change is in `define` and its change-iteration count is 1

#### Scenario: Used answer allows one return
- **WHEN** a return without an id used the answer `continue`, and later returns reach the cap again
- **THEN** the result is `stuck-raised` with the id of a new request

#### Scenario: Return after stop with the id
- **WHEN** the Stuck request is answered `stop` and the return is called with its id
- **THEN** the result is `stuck-not-allowing` and no request is opened

#### Scenario: Return after stop with a new reason
- **WHEN** the Stuck request is answered `stop` and the return is called without an id and with another reason
- **THEN** the result is `stuck-raised` with the id of a new open request holding that reason, and the change does not move

#### Scenario: Stuck request of another cause
- **WHEN** the return is called with the id of a unit's Stuck request answered `continue`
- **THEN** the result is `stuck-not-allowing` and the change does not move

### Requirement: Dependency block before build
A `nextPhase` whose target phase is of kind `build`, or comes after the flow's first `build` phase, MUST be refused with `phase-incomplete` listing each unmerged dependency when the project's `dependencyBlock` is `build`; with `start`, every `nextPhase` of a change with an unmerged dependency MUST be refused the same way. Dependency issues SHALL be listed together with every other failing condition in the same `phase-incomplete` refusal. When a refusal lists a dependency issue, the service SHALL record a `dependency-wait` timeline row (once per phase iteration) with the unmerged dependencies, so the status shows the wait; the row is a recorded fact and the reason disappears once the dependencies are merged. Recording a merge SHALL apply the `start` rule the same way. The main agent of a change that waits is told when its last dependency is merged (see "Merged dependency wakes the waiting change").

#### Scenario: Plan runs in parallel, build waits
- **WHEN** a change with an unmerged dependency in a project with `dependencyBlock` `build` moves from `define` to `plan` and then calls `nextPhase` from `plan`
- **THEN** the first move succeeds, the second is refused listing the dependency, the change's status is `blocked` with reason `dependency-not-merged`, and after the dependency is merged its status is no longer `blocked` without another call

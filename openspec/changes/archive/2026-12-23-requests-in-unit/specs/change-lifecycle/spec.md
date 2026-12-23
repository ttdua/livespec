## MODIFIED Requirements

### Requirement: Change iterations cap
A return to a phase of kind `specify` after a phase of kind `plan` was left in the change SHALL count as one change iteration. The cap SHALL be the pinned flow's `loops.change_iterations`, or 3 when the pack does not set it. A return that would exceed the cap SHALL NOT be refused and SHALL NOT move the change: it SHALL succeed with outcome `stuck-raised` and the request id, after raising one Stuck request through the `StuckRequests` port (idempotent per change and iteration count) and recording a `stuck-raised` row in the same transaction, so that either both are stored or neither is; a repeated over-cap return while that request is pending SHALL return the same request id and record no row. When the `stuck-raised` row exists without a request, the over-cap return SHALL open the request and record no second row. `returnToPhase` SHALL accept an optional `stuckRequestId`: when the port reports that request answered with an option that allows the return, the change SHALL move and its change-iteration count SHALL restart at 1 (choosing an option restarts the budget); when the request is unanswered, dismissed or answered otherwise, the result SHALL be `stuck-not-allowing` and nothing changes. A `stuckRequestId` given while the return is within the cap SHALL be ignored.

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

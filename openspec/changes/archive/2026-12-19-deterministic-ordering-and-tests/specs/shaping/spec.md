## MODIFIED Requirements

### Requirement: Concurrency limit
The number of active Shapings across the application SHALL NOT exceed the limit read from the `ShapingLimit` port (the app setting `limits.shapingSessions`). Opening a Shaping SHALL store it `active` when fewer active Shapings exist and no Shaping is queued, and `queued` otherwise, counting inside its transaction, so a new Shaping never overtakes an older queued one. Approving or declining an active Shaping SHALL, in the same transaction, activate queued Shapings oldest first (by open time, then id, across projects) while the count is below the limit, so a Shaping that ends never leaves a free place unused. `activateQueued` SHALL do the same on its own; the application SHALL call it when the app settings change and at start. Each activation SHALL record an `activated` row and publish `shaping.activated`; a Shaping opened active SHALL also publish `shaping.activated` after `shaping.opened`. An activation of a Shaping of another project SHALL bump that project's Shapings version by one in the same transaction. Lowering the limit below the number of active Shapings MUST NOT deactivate any; new Shapings queue until the count is below the limit.

#### Scenario: The third Shaping is queued
- **WHEN** the limit is 2 and three Shapings are opened
- **THEN** the first two are active with an `activated` row, the third has status `queued` and no `activated` row, and `shaping.activated` was published for the first two only

#### Scenario: Declining frees a place
- **WHEN** the limit is 2, two Shapings are active and one is queued, and one active Shaping is declined
- **THEN** in the same transaction the queued Shaping becomes active, and `shaping.declined` then `shaping.activated` are published

#### Scenario: Activation rolls back with its decline
- **WHEN** the limit is 1, one Shaping is active and one queued, and the decline's transaction throws after the activation is written
- **THEN** the first Shaping is still active, the second still queued, and no event is published

#### Scenario: Activation in another project
- **WHEN** the limit is 1, project `p1` has an active Shaping and project `p2` a queued one, and the `p1` Shaping is declined
- **THEN** the `p2` Shaping is active, and the Shapings version of each project rose by exactly 1

#### Scenario: A new Shaping does not overtake a queued one
- **WHEN** the limit is 1 with one active and one queued Shaping, the limit is raised to 2, and a Shaping is opened before `activateQueued` runs
- **THEN** the new Shaping is `queued` and the older queued Shaping is still first in line

#### Scenario: Lowering the limit keeps active Shapings
- **WHEN** the limit is 2 with two active Shapings and it is lowered to 1
- **THEN** both stay active and the next opened Shaping is `queued`

#### Scenario: Raising the limit activates queued Shapings
- **WHEN** the limit is 1 with one active and two queued Shapings, the limit is raised to 3 and `activateQueued` runs
- **THEN** both queued Shapings become active, the older first

#### Scenario: Queued Shapings opened in the same instant activate in open order
- **WHEN** the limit is 1 with one active Shaping, two Shapings are opened under a clock that returns one instant, with the system `IdGenerator`, and the active one is declined
- **THEN** the first opened of the two queued Shapings becomes active

## ADDED Requirements

### Requirement: Fix loop wiring
The composition root SHALL migrate the store with the `fixloop` migrations and bind the fix loop service over the units, reviews, changes and durable docs services, the session pool, the repo workspace and git, resolving each at the call so no resolution cycle forms. It SHALL contribute the fix loop's effect handlers to the effects dispatcher. At app start it SHALL subscribe the service to its events before the effects dispatcher starts, and continue the stored builds and dispatches once the session pool's recovery has ended. Disposal SHALL cancel a running start or finish and wait for the driver before the store is closed, leaving the stored builds as they are.

#### Scenario: Unit built through the app
- **WHEN** a test wires the container with fakes and a scripted agent, dispatches unit `form` of a change in `build`, `Verify` turns green, and the implementer reports and ends its turn
- **THEN** `form` is `done`, its implementer session is `resting`, and the main session received one `signal`

#### Scenario: Five rounds through the app
- **WHEN** a test wires the container with fakes, `Verify` stays red, and the implementer reports in every round
- **THEN** five finish receipts with rounds 1 to 5 exist, two implementer sessions were opened, one Stuck request about the unit is waiting, and the unit is `stuck`

#### Scenario: Loop continues in a new container
- **WHEN** the container is disposed after a red receipt of round 1 and before round 2 starts, and a new container starts on the same store
- **THEN** round 2 starts once

#### Scenario: Stopped while finishing
- **WHEN** the container is disposed while the finish of round 1 runs `Verify`, and a new container starts on the same store with `Verify` green
- **THEN** one finish receipt exists, green with round 1, and the build has ended `green`

#### Scenario: Review through the app
- **WHEN** a reviewer is dispatched for a change in `review` and completes its round with no finding
- **THEN** its session is `closed` and the exit check of `review` reports no review issue

#### Scenario: Data directory from before the fixloop migrations
- **WHEN** the container is built on a data directory whose database ran every other module's migrations but not the `fixloop` migrations
- **THEN** the build succeeds and the build table exists

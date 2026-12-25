## ADDED Requirements

### Requirement: Shipping wiring
The composition root SHALL migrate the store with the `shipping` migrations and bind the shipping service over the bound project forge, specs export, repo workspace, changes, requests, durable docs and change issue read. It SHALL register its effect handlers with the effects dispatcher, its status signal source and the durable docs check of the ship phase with the changes service, and its part of closing a change with the transaction of every changes command. Git credentials for a push or fetch SHALL come from the project's connection at each call and MUST be passed for that call only. At start, after the effects dispatcher started, it SHALL subscribe to `request.answered` and start the watcher; disposal SHALL stop both before the store is closed.

#### Scenario: Approved gate opens a pull request in the wired app
- **WHEN** a test wires the container with fakes and the in-memory forge, a change is in `ship`, and the user approves its Ship gate
- **THEN** the in-memory forge holds one pull request from the change's branch

#### Scenario: Merged change in the wired app
- **WHEN** the user then merges it with every check green and the effects dispatcher runs
- **THEN** the change is `done`, its delta is in the living docs, its linked issue is closed and the board lists no reason for it

#### Scenario: Abandoned change in the wired app
- **WHEN** a change with a delta, an open pull request and a linked issue is abandoned and the effects dispatcher runs
- **THEN** its spec locks are released, the pull request is closed and the issue has lost the label

#### Scenario: Data directory from before the shipping migrations
- **WHEN** the container is built on a data directory whose database already ran every other module's migrations but not the `shipping` migrations
- **THEN** the build succeeds and the `shipment` table exists

#### Scenario: Watcher stops on dispose
- **WHEN** the built container is disposed
- **THEN** the watcher's scheduled run is cancelled before the store is closed

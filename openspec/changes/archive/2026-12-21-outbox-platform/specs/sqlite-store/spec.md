## ADDED Requirements

### Requirement: Commit listeners
The store SHALL let a caller attach a commit listener with an error callback to a database handle and detach it. After a unit commits, the transaction helper SHALL call the handle's listeners in attach order with the effects the unit newly added, and MUST NOT call them when it added none or rolled back. A listener's error SHALL go to its error callback and MUST NOT fail the helper or skip other listeners. Effects enqueued outside the helper notify no listener.

#### Scenario: Listener receives the new effects after commit
- **WHEN** a listener is attached and a unit enqueues one new effect and one effect whose key is already reserved, and commits
- **THEN** the listener is called once, after the commit, with only the new effect

#### Scenario: No new effect, no call
- **WHEN** a listener is attached and a unit records events but enqueues no new effect, and in a second case a unit enqueues an effect and then throws
- **THEN** the listener is not called

#### Scenario: Throwing listener does not fail the unit
- **WHEN** listeners A and B are attached, A throws, and a unit enqueuing one effect commits
- **THEN** the helper returns the unit's result, A's error callback receives the error and B is called

#### Scenario: Listeners run in attach order
- **WHEN** listeners A and then B are attached and a unit enqueuing one effect commits
- **THEN** A is called before B

#### Scenario: Detached listener is not called
- **WHEN** a listener is attached, detached, and a unit enqueuing one effect commits
- **THEN** the listener is not called

#### Scenario: Listeners are per handle
- **WHEN** a listener is attached to one database handle and a unit enqueuing one effect runs on another handle
- **THEN** the listener is not called

### Requirement: Outbox prune
The store SHALL provide an outbox prune that sets the payload to the JSON value `null` and clears the last error of every `done` effect last updated before a given instant, keeping its row, state and idempotency key, and MUST leave effects in every other state unchanged; it SHALL return how many effects it changed.

#### Scenario: Old done effects lose their payload and keep their key
- **WHEN** `done` effects were last updated 8 days ago, exactly 7 days ago and 6 days ago, a `failed` effect and a `pending` effect were last updated 8 days ago, and the prune runs with the instant 7 days before now
- **THEN** the prune reports 1, the `done` effect of 8 days ago has payload `null` and no last error, and every other effect keeps its payload and last error

#### Scenario: Pruned key still blocks a second run
- **WHEN** a `done` effect was pruned and an effect with the same idempotency key is enqueued, and the dispatcher processes due effects
- **THEN** the enqueue reports that nothing was added, and no handler is called

### Requirement: Outbox retention task
The store SHALL provide an outbox retention task over a retention source (days), an injected clock and scheduler. It SHALL prune with now minus the retention when started and every 24 hours until stopped, reading the retention each run; a retention that is not a positive integer MUST fail the run unpruned. A failed run SHALL be logged at `warn` and MUST NOT stop later runs; stopping SHALL wait for a run in progress, and a stopped task MUST NOT run again.

#### Scenario: Retention repeats daily and reads the retention each run
- **WHEN** the retention task is started with a fake scheduler and a retention of 30 days, the retention changes to 1 day, and 24 hours pass
- **THEN** it ran twice, and the second run pruned `done` effects older than 1 day

#### Scenario: Failed run does not stop the retention
- **WHEN** the first retention run fails and 24 hours pass
- **THEN** the failure is logged at `warn` and the second run prunes

#### Scenario: Invalid retention prunes nothing
- **WHEN** the retention source answers 0, and in a second case -1, and the retention runs over a `done` effect last updated 8 days ago
- **THEN** the run is logged at `warn` and the effect keeps its payload

#### Scenario: Stop waits for the run and ends the task
- **WHEN** the retention task is stopped while a run is in progress, and 24 hours then pass
- **THEN** stopping resolves after that run finishes, and no further run starts

### Requirement: Failed effects listing
The store SHALL list the effects in state `failed`, newest failure first and then highest id first, each with its id, kind, idempotency key, last error and the time it failed. The listing MUST NOT return payloads.

#### Scenario: Failed effects are listed newest first
- **WHEN** effect `a` failed at 10:00, effect `b` failed at 11:00 and effect `c` is `done`
- **THEN** the listing returns `b` then `a`, each with its kind, key, last error and failure time, and no payload

#### Scenario: Retried effect leaves the listing
- **WHEN** a failed effect is retried on request
- **THEN** the listing no longer returns it

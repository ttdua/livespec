## MODIFIED Requirements

### Requirement: IdGenerator port
`IdGenerator` SHALL expose `next(kind)` returning a new identifier of that kind that `parseId` accepts and that no earlier call of the same generator returned. The `system` entry SHALL provide a generator of time-ordered UUIDs (UUID version 7, in their canonical lowercase form, so all have the same length): each system id MUST compare greater, by code point, than every system id minted earlier in the same process, also within one millisecond, so that an order by time then id follows creation order. The `fakes` entry SHALL provide `SequentialIdGenerator`, which returns `<kind>-1`, `<kind>-2`, … counted per kind.

#### Scenario: Ids are unique and valid
- **WHEN** 1000 ids of the same kind are generated
- **THEN** all are distinct and each is accepted by `parseId` for that kind

#### Scenario: System ids follow creation order
- **WHEN** the system generator returns 1000 ids of mixed kinds in one burst
- **THEN** each id compares greater, by code point, than the one returned before it

#### Scenario: Sequential ids are predictable
- **WHEN** a new `SequentialIdGenerator` generates two change ids and one unit id
- **THEN** they are `change-1`, `change-2` and `unit-1`

### Requirement: Fake control hooks
Fakes SHALL offer control hooks for the situations application tests need: seeding repositories and branch heads and setting checks on the forge fake; writing and reading files in the git fake and scripting the clone progress a remote reports; defining command outcomes in the Verify fake; arranging answers and failures per decision in the decider fake; holding turns and recording delivered Inputs in the agent session fake. A held turn or a held clone SHALL end only on an explicit control call, a cancel or a request the test names, never after a delay.

#### Scenario: Forge checks can be arranged
- **WHEN** a test sets the checks of a pull request on the forge fake to one failing check
- **THEN** reading the check summary returns state `failure` with that check

#### Scenario: Decider failures can be arranged
- **WHEN** a test arranges the session decision of the decider fake to fail with `unavailable`
- **THEN** the next session decision returns an error with code `unavailable`

#### Scenario: Delivered Inputs are recorded
- **WHEN** two Inputs are delivered to a session of the agent session fake
- **THEN** the fake's record of delivered Inputs lists both, in order, once each

#### Scenario: Clone progress can be scripted
- **WHEN** a test scripts the git fake's remote to report 10, 50 and 100 percent and clones it with an `onProgress` callback
- **THEN** the callback receives those values in order with phase `receiving`, then `resolving` at 100

#### Scenario: Clone can be held for a cancel
- **WHEN** a test holds the git fake's clone, aborts the signal and releases it
- **THEN** the clone returns an error with code `failed` and `details.cancelled` true, and no directory remains

#### Scenario: Held turn waits for its control
- **WHEN** a test holds a turn of the agent session fake and does not release it
- **THEN** the turn stays running until the test releases or cancels it, whatever time passes

## MODIFIED Requirements

### Requirement: Unit amendments
After the lock, a change in a phase after its plan phase SHALL change its plan only through `requestAmendment` with an operation `edit` (a full replacement contract of an existing unit), `add` (a new unit with a name no unit of the change has) or `drop` (a unit not done), a reason and the asking session. An `edit` or `drop` of a stuck unit SHALL be allowed; it is the way out of a Stuck request answered `stop`, besides a return to an earlier phase. The whole resulting plan MUST pass the contract rules; dropping a done unit or a unit another remaining unit depends on, and a second pending amendment for the same unit name, MUST be refused with `invalid-amendment`. A valid amendment SHALL open one `amendment` request through the `UnitRequests` port, about the unit for an edit or a drop and about the change for an add, and store the amendment as pending, keyed by unit name, in one transaction. The request SHALL be opened only after every check has passed, so a refused or failed `requestAmendment` MUST leave no request. When that request is answered `approve`, the amendment SHALL be applied: an edit replaces the contract and its locked digest, an add creates a locked unit classified as in "Unit classification", a drop marks the unit dropped; an applied edit of a stuck unit SHALL restart its budget. Any other answer or a withdrawal SHALL record it rejected and change no unit.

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

### Requirement: Attempt events
Every finish receipt SHALL publish, after commit, `unit.attempt-finished` with the change id, the unit id, the round number within the unit's current budget (it restarts at 1 after a budget restart and does not restart when the digest changes) and the receipt outcome, all set by the application from its own records. A refused finish MUST publish no `unit.attempt-finished`.

#### Scenario: Rounds numbered from 1
- **WHEN** `form` finishes red and then green
- **THEN** two `unit.attempt-finished` events are published with rounds 1 and 2 and outcomes `red` and `green`

### Requirement: Fix-loop budget
Each unit SHALL have a budget of fix rounds equal to the pinned pack's `loops.fix_rounds`, or 5 when absent; one round is one finish receipt, whether it fixes a failed `Verify` or a review finding. When a finish uses the last round and the unit is not done, the service SHALL raise one Stuck request about the unit through the `UnitRequests` port (idempotent per unit and budget) and store its id on the unit in the transaction that records the receipt; when the request cannot be opened, the finish SHALL fail and record nothing, and it can be repeated. The unit SHALL then be `stuck`; its start and finish MUST be refused with `unit-stuck`. A unit can also become stuck without a finish, for example when a finding is opened on it or its contract changes after a green last round. Such a unit has no Stuck request, so a `start` or `finish` refused with `unit-stuck` SHALL raise the missing request and store its id in one transaction, only while the unit is still stuck and has none. A failure of that raise MUST be logged and MUST NOT replace the refusal, and the next refused call SHALL raise it again. When that Stuck request is answered `continue`, the budget SHALL restart from the next finish; any other answer or a withdrawal MUST keep the unit stuck until an approved amendment edits or drops it (see "Unit amendments").

#### Scenario: Five red rounds raise Stuck
- **WHEN** a unit of a pack without `fix_rounds` finishes red five times
- **THEN** one Stuck request is raised for it, it is `stuck`, and a sixth `start` is refused with `unit-stuck`

#### Scenario: Continue restarts the budget
- **WHEN** the Stuck request is answered `continue` and the unit finishes red once more
- **THEN** the unit is not stuck and that receipt is round 1 of the new budget

#### Scenario: Last round is stored with its Stuck request
- **WHEN** a finish uses the last round and the unit is not done
- **THEN** the receipt, the Stuck request and its id on the unit are stored in one write, and the plan version rises by 1

#### Scenario: Failed Stuck request records no round
- **WHEN** a finish uses the last round and opening the Stuck request fails
- **THEN** the finish fails, no receipt is recorded and the unit is still `running`; repeating the finish records the round and raises one Stuck request

#### Scenario: Failed receipt leaves no Stuck request
- **WHEN** a finish uses the last round and storing the receipt fails
- **THEN** the finish fails and no Stuck request is stored

#### Scenario: Finding after a green last round raises Stuck on the next start
- **WHEN** in a change in `build` a unit finished green on its last round, a finding is then opened on it, and `start` is called twice
- **THEN** both calls are refused with `unit-stuck`, and one Stuck request is raised and its id stored on the unit

#### Scenario: Failed raise keeps the refusal
- **WHEN** that `start` is refused and raising the missing request fails
- **THEN** the result is `unit-stuck` and a warning with ids and a code is logged; a further `start`, with opening working again, raises the request and stores its id

### Requirement: Units changed event
Every transaction that writes a change's units (plan write, classification edit, lock, unlock, receipt with the Stuck request id it causes, amendment, missing Stuck request id, budget restart) SHALL write in one transaction and increase the plan version by 1 and publish `units.changed` with the change id and the new version after commit. A refused command MUST NOT change the version or publish, except a `start` or `finish` refused with `unit-stuck` that raises the unit's missing Stuck request (see "Fix-loop budget").

#### Scenario: Write publishes the version
- **WHEN** a plan is written in `plan`, the change moves to `build` and a unit starts
- **THEN** three `units.changed` events with versions 1 (write), 2 (lock) and 3 (start) are published

#### Scenario: Missing Stuck request publishes once
- **WHEN** a `start` refused with `unit-stuck` raises the missing Stuck request, and `start` is called again
- **THEN** one `units.changed` event is published for the first call and none for the second

## ADDED Requirements

### Requirement: Request writes inside a caller's transaction
The package SHALL export `openInUnit(deps, unit, input)` and, for the change-iterations cap, `raiseIterationStuckInUnit(deps, unit, cap)`, which open a request through a caller's unit of work of `@livespec/store`, with the validation, refusals and idempotency key of "Opening a request". They MUST read and write only through that unit and record `request.opened` on it for the caller to publish after commit. A refusal MUST have written nothing.

#### Scenario: Request rolls back with the caller
- **WHEN** a caller's unit opens a Stuck request with `openInUnit` and then throws
- **THEN** no request is stored and no `request.opened` is published

#### Scenario: Committed request publishes through the caller
- **WHEN** a caller's unit opens a Stuck request with `openInUnit` and commits, and the caller publishes the unit's events
- **THEN** the request is open in round 1, and one `request.opened` with its id is published

#### Scenario: Same key inside a unit returns the stored request
- **WHEN** `openInUnit` is called with a key already used in the project
- **THEN** it returns the stored request, and the unit has no new request and no event

#### Scenario: Incomplete request is refused inside a unit
- **WHEN** `openInUnit` is called with a Stuck request without evidence and the caller commits
- **THEN** the result is `incomplete-request` and nothing is stored

### Requirement: Gates are not opened inside a caller's transaction
A gate needs the evidence and review findings checks, which cannot run inside a transaction. `openInUnit` MUST therefore reject every gate kind by throwing, so that the caller's transaction rolls back.

#### Scenario: Gate kinds are rejected
- **WHEN** a caller's unit opens a Define gate with `openInUnit`
- **THEN** the call throws and nothing of the caller's unit is stored

## MODIFIED Requirements

### Requirement: Evidence must resolve
Every evidence reference of a request SHALL be resolved through the `EvidenceResolver` port when the request is opened or revised, except when it is opened inside a caller's transaction; a reference that does not resolve MUST refuse the request with `unresolved-evidence` listing those references, storing nothing. A reference whose item changed since its referenced version SHALL count as resolved. The caller of a request opened inside its transaction MUST cite only items it read or writes in that transaction.

#### Scenario: Unresolvable reference is refused by name
- **WHEN** a question cites one existing requirement and one unit that does not exist
- **THEN** the result is `unresolved-evidence` listing only the unit reference, and nothing is stored

#### Scenario: No resolver call inside a transaction
- **WHEN** a Stuck request citing its change is opened with `openInUnit`
- **THEN** it is stored and the evidence resolver was not called

### Requirement: Gate and Stuck queries for changes
The service SHALL report a gate approved for a change, phase and iteration only when a gate request with that origin is answered `approve`, and a phase iteration escalated when a Plan gate request with that origin exists in any state. The package SHALL raise the Stuck request of the change-iterations cap inside the caller's transaction (see "Request writes inside a caller's transaction"), idempotently per change and iteration count from the change's origin, the iteration count and the return reason given by the caller, with the ask naming the cap, the reason as why now, the change as evidence, the options `continue` (allows the return) and `stop`, and blocking if not answered. The service SHALL report its answer as `allowing` (answered `continue`), `not-allowing` (answered `stop` or withdrawn) or `pending` (open). A withdrawn Plan gate SHALL still count as escalated for its iteration. It SHALL report, per change of a project, its open blocking requests as `open-request` status reasons with the ask as detail.

#### Scenario: Approval counts only for its iteration
- **WHEN** the Define gate of change `c1` in `define` iteration 1 is approved
- **THEN** the gate is approved for `c1`, `define`, 1 and not for iteration 2

#### Scenario: Stuck raised once
- **WHEN** the Stuck request is raised twice for change `c1` at 4 iterations and then answered `continue`
- **THEN** both raises return the same request id and its answer is `allowing`

#### Scenario: Open blocking request is a status reason
- **WHEN** change `c1` has one open blocking question and change `c2` has one open non-blocking question
- **THEN** the reasons are `open-request` for `c1` only

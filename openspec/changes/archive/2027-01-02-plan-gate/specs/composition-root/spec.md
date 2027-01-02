## ADDED Requirements

### Requirement: Plan gate wiring
The composition root SHALL bind the plan approval of an answer, the state that guards a plan write, and the revision and gate withdrawal of a phase move to adapters that read and write only through the transaction they are given. `GateStatus` SHALL report an iteration as escalated when a Plan gate was requested in it or the units service names a reason to ask.

#### Scenario: Plan written during an approval in the app
- **WHEN** the wired app holds an open Plan gate, the user's approval is sent with the content version read before, and the agent's plan write is stored before the answer
- **THEN** the result is `stale`, the gate is open and the plan holds the write

#### Scenario: Approval during a plan write in the app
- **WHEN** a plan write has read the change, and the user's approval is stored before the write
- **THEN** the write is refused with `gate-approved` and `next_phase` enters `build` with the approved plan

#### Scenario: Escalated by a unit
- **WHEN** a project has `planGate` `on-escalation` and its change a unit tagged `security-review`
- **THEN** `nextPhase` from `plan` is refused for the missing approval, and after the approval it moves

#### Scenario: Not escalated
- **WHEN** the same project has a change whose plan passes every check and names no reason
- **THEN** `nextPhase` from `plan` moves without a gate

### Requirement: Main agent message wiring
The effects dispatcher SHALL have contributions for the messages of the changes and units modules, delivered by the session pool, so that an idle main session starts a turn. At app start the units service SHALL send the awaited messages about base runs after the Verify runner has closed the interrupted runs.

#### Scenario: Idle agent is woken
- **WHEN** the main session of the wired app is idle, and its change is resumed
- **THEN** the session starts a turn with the message

#### Scenario: Stop during a base run
- **WHEN** `composeApp` starts on a database with a running base run and its awaited message
- **THEN** the run is closed as cancelled and the main session has one message about it

## MODIFIED Requirements

### Requirement: Answer checks wiring
The composition root SHALL bind the `AnswerUnits` port of the user answers to an adapter that opens one transaction on the app store and reads the evidence, the drafts, the review findings the conditions of a Define gate and the plan of a Plan gate through it, resolving references as the reference search does. Only the user answers SHALL take that port. A findings, conditions or plan approval adapter given to the app SHALL replace that check.

#### Scenario: Spec edited during an approval
- **WHEN** the wired app holds an open Define gate, the user's approval is sent with the content version read before, and the agent's edit of the spec delta is stored before the answer
- **THEN** the result is `stale`, the gate is open and the delta holds the edit; after reading again the approval succeeds

#### Scenario: Cited requirement edited during an answer
- **WHEN** a question cites a requirement and a merge gives it a new version after the answer was sent and before it is stored
- **THEN** the result is `stale`

## MODIFIED Requirements

### Requirement: Request kinds and subjects
A request SHALL have one kind of `REQUEST_KINDS` and one subject: a change (optionally one of its units) or a Shaping. A request about a change SHALL carry its origin set by the application, not by the agent: the phase id, phase kind and iteration of the change when it was asked, and optionally the unit, attempt and asking session. The caller of the service (the MCP tool layer or a composition adapter) SHALL read the origin from the change; the package does not read changes itself. A Define gate, Plan gate and Ship gate request MUST have a change subject whose origin phase kind is `specify`, `plan` and `ship` respectively, a Shaping review MUST have a Shaping subject, and a question MAY have a Shaping subject, which needs no origin phase; any other combination MUST be refused with `invalid-subject`.

#### Scenario: Plan gate outside a plan phase is refused
- **WHEN** a Plan gate request is opened for a change whose origin phase kind is `build`
- **THEN** the result is `invalid-subject` and nothing is stored

#### Scenario: Change subject without origin is refused
- **WHEN** a question about a change is opened without an origin phase
- **THEN** the result is `invalid-subject`

#### Scenario: Question about a unit
- **WHEN** a question is opened about unit `U3` of a change in `build` iteration 1, asked by session `s-1`
- **THEN** the stored request has the change and unit as subject and origin `build`, iteration 1 and session `s-1`

#### Scenario: Question about a Shaping
- **WHEN** a question with two options is opened about Shaping `s-1`, asked by session `sess-4`, without an origin phase
- **THEN** it is open with the Shaping as subject and asker `sess-4`, and `request.opened` names Shaping `s-1`

#### Scenario: Other kinds about a Shaping are refused
- **WHEN** a Stuck request and a Define gate are opened about a Shaping
- **THEN** each result is `invalid-subject` and nothing is stored

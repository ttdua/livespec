## ADDED Requirements

### Requirement: Agent progress rows
A `progress` step of a change SHALL read `Progress`, `Ready` or `Blocked` by its mark, with the agent's text as its note, and a `document-written` step SHALL read `Change document written`.

#### Scenario: Progress of the main agent
- **WHEN** the user opens the dialog of a change whose agent reported `spec drafted` as progress and then `waiting for the approval` as ready
- **THEN** the timeline ends with a row `Progress` noting `spec drafted` and a row `Ready` noting `waiting for the approval`

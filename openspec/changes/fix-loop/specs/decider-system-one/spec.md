## ADDED Requirements

### Requirement: Fix round words
The fix round of a session or effort request, which is the unit's round number, SHALL be sent as `first attempt` for round 1, `retry after one failure` for round 2 and `retry after several failures` from round 3.

#### Scenario: Words by round
- **WHEN** requests with fix rounds 1, 2, 3 and 4 are sent
- **THEN** they hold `first attempt`, `retry after one failure`, `retry after several failures` and `retry after several failures`

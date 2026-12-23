## MODIFIED Requirements

### Requirement: Shaping progress
`recordProgress(id, text, actor)` SHALL append a `progress` timeline row recording the actor as given (any of `user`, `agent` and `application`) with the trimmed text as its detail, and bump the Shapings version, in one transaction, on an active Shaping, also while its brief is in review. It SHALL publish `shaping.step-recorded` with step `progress` after commit, so open screens show it.

#### Scenario: Progress during review
- **WHEN** an agent records progress `surveyed the rate limiter` on a Shaping whose brief is in review
- **THEN** its timeline ends with a `progress` row, actor `agent`, holding that text, the Shapings version rose by 1, and one `shaping.step-recorded` event with step `progress` was published

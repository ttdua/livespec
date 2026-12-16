## MODIFIED Requirements

### Requirement: Effort at creation
The effort of a session decision SHALL be the level of its effort score mapped by the stored effort cut points of the project mode, as for an effort re-decision without a current level: no lowering margin applies. An answer without effort probabilities SHALL keep its answered effort. The level SHALL then pass the risk floor of `decider-system-one` › "Risk floor". The same stored effort parameters MUST serve creation and re-decision.

#### Scenario: Same mapping as a re-decision
- **WHEN** the effort probabilities over `low`, `medium`, `high` and `xhigh` are 0.1, 0.2, 0.5 and 0.2 in mode `standard` with the seed effort cut points
- **THEN** the effort is `high`, the level a re-decision gives for the same score

#### Scenario: Edited effort cut point is used at creation
- **WHEN** `highMax` is stored as 2.2 and the effort score is 2.0
- **THEN** the effort at creation is `high`

#### Scenario: Effort without probabilities
- **WHEN** the answer carries effort `medium` and no effort probabilities, for a request with no risk signal and no risk answer
- **THEN** the effort is `medium`

#### Scenario: Floor after the cut points
- **WHEN** the effort score is 0.3 in mode `standard` with the seed cut points and the request carries the signal `migration`
- **THEN** the effort is `high`, and the recorded effort score stays 0.3

### Requirement: Session decision record
Each session decision record SHALL hold the tuning data: the offered tiers, tier probabilities, tier score, tier cut points, requested and used tier, rule, model probabilities, chosen model, effort probabilities, effort score, effort cut points and level (after the risk floor), the risk block of `decider-system-one` › "Risk floor", the rubric version the request was asked under, the answering entry or `rules`, and `answeredBy` when the rules decided after an answer.

#### Scenario: Record keeps the tuning data
- **WHEN** entry A answers with tier, model and effort probabilities and the decision is stored
- **THEN** the record holds every listed field with entry `A`

#### Scenario: Rules decision keeps the rubric version
- **WHEN** every entry fails for a session request asked under rubric version 2 and the rules decide
- **THEN** the record holds rubric version 2


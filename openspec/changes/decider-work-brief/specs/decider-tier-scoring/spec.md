## MODIFIED Requirements

### Requirement: Session decision record
Each session decision record SHALL hold the tuning data: the offered tiers, tier probabilities, tier score, tier cut points, requested and used tier, rule, model probabilities, chosen model, effort probabilities, effort score, effort cut points and level, the rubric version the request was asked under, the answering entry or `rules`, and `answeredBy` when the rules decided after an answer.

#### Scenario: Record keeps the tuning data
- **WHEN** entry A answers with tier, model and effort probabilities and the decision is stored
- **THEN** the record holds every listed field with entry `A`

#### Scenario: Rules decision keeps the rubric version
- **WHEN** every entry fails for a session request asked under rubric version 1 and the rules decide
- **THEN** the record holds rubric version 1

## MODIFIED Requirements

### Requirement: Candidates for a decision
Listing candidates for a role SHALL return, as `ModelCandidate` values (model, tier, scores, the source of the scores when the model has one, blended cost per million tokens), the worker models whose agent is enabled and whose last check succeeded, which are enabled, available and have a tier, whose tier is `frontier` only when frontier is allowed, and for which a `work` acquire with that role would succeed. Listing MUST NOT hold a slot. The blended cost MUST be `(3 × input + output) / 4` and absent when either price is missing.

#### Scenario: Ineligible models are left out
- **WHEN** the pool has an enabled tiered model, a disabled model, an untiered model, an unavailable model, and a `frontier` model, and frontier is not allowed
- **THEN** only the enabled tiered model is listed

#### Scenario: Full agent hides its models
- **WHEN** an agent's slots are all held
- **THEN** none of its models is listed

#### Scenario: Full shaping limit hides shaping candidates only
- **WHEN** `shapingSessions` is 1 and one shaping session holds a slot
- **THEN** listing for role `shaping` returns no candidate, and listing for role `main` returns the eligible models

#### Scenario: Blended cost
- **WHEN** a listed model costs input 3 and output 15 per million tokens
- **THEN** its candidate has `costPerMTokens` 6

#### Scenario: Score source is listed
- **WHEN** one listed model's scores were edited by the user and another's were applied from a decider scoring, and a third has no scores
- **THEN** their candidates carry score source `user`, `decider` and none


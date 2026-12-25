# decider-tier-scoring Specification

## Purpose

Defines how `@livespec/decider-system-one` turns a decider's session answer into a model tier, a model and an effort:
- the offered tiers, the tier score from the tier probabilities, and the tier from per-mode cut points stored and seeded in the `deciders` module;
- the model inside the tier by the highest model probability, and an answer without a tier decided by its answered model;
- the project setting `emptyTier` for a tier without an eligible model (nearest tier in that direction, then the other), never to `frontier` and never silent;
- the effort at creation from the effort cut points shared with the re-decision, without the lowering margin;
- the session decision record that keeps the data for tuning, and the `no-candidate` result.

## Requirements


### Requirement: Offered tiers
A session decision request SHALL offer the tiers `basic`, `broad` and `deep`, and `frontier` only when the project allows frontier. An answered tier or a tier probability naming a tier that was not offered MUST make the answer invalid, so the next entry is asked.

#### Scenario: Frontier off
- **WHEN** a session request is built for a project with frontier off
- **THEN** the tier question offers `basic`, `broad` and `deep` only

#### Scenario: Frontier on
- **WHEN** a session request is built for a project with frontier on
- **THEN** the tier question offers `basic`, `broad`, `deep` and `frontier`

#### Scenario: Unoffered tier is invalid
- **WHEN** frontier is off and entry A answers tier probabilities that include `frontier`
- **THEN** A is recorded as failed and the next entry is asked

### Requirement: Tier score
The tier score of an answer SHALL be `Σ rank(tier) × P̂(tier)` rounded to 3 decimals, with ranks `basic` 0, `broad` 1, `deep` 2 and `frontier` 3, and `P̂` the answer's tier probabilities over the offered tiers renormalised to sum 1. An answer with no tier probabilities, or whose tier probabilities sum to 0, MUST have no tier score.

#### Scenario: Score from probabilities
- **WHEN** the offered tiers are `basic`, `broad` and `deep` with probabilities 0.2, 0.5 and 0.3
- **THEN** the tier score is 1.1

#### Scenario: Probabilities are renormalised
- **WHEN** the offered tiers are `basic`, `broad` and `deep` with probabilities 0.1, 0.2 and 0.5 (sum 0.8)
- **THEN** the tier score is 1.5

#### Scenario: All zero probabilities
- **WHEN** every tier probability is 0
- **THEN** the answer has no tier score

### Requirement: Tier from stored cut points
The requested tier of a session decision SHALL be taken from the tier score and the stored cut points of the project mode with rule `cut`: `frontier` at or above `frontierMin`, otherwise `basic` at or below `basicMax`, otherwise `broad` at or below `broadMax`, otherwise `deep`. A cut stored as none MUST be unreachable, and so MUST `frontierMin` when the project does not allow frontier. The cut points MUST come from stored parameters, not from constants in the logic.

#### Scenario: Seed cut points in standard mode
- **WHEN** no tier parameter was edited, frontier is on, the mode is `standard`, and the tier scores are 0.8, 1.3, 1.8 and 2.2
- **THEN** the tiers are `basic`, `broad`, `deep` and `frontier`

#### Scenario: Score at a cut goes to the lower tier
- **WHEN** the tier score is exactly 1.045 in mode `standard` with the seed cut points
- **THEN** the tier is `basic`

#### Scenario: Score at frontierMin is frontier
- **WHEN** frontier is on and the tier score is exactly 2.055 in mode `standard` with the seed cut points
- **THEN** the tier is `frontier`

#### Scenario: Frontier off
- **WHEN** frontier is off, `frontierMin` of `standard` is stored as 1.7 and the tier score is 1.8
- **THEN** the tier is `deep`, where frontier on would give `frontier`

#### Scenario: Edited cut point changes the tier
- **WHEN** `broadMax` of `standard` is stored as 1.9 and the tier score is 1.8
- **THEN** the tier is `broad`, where the seed cut points would give `deep`

### Requirement: Tier without a score
An answer with an answered tier and no tier score SHALL use the answered tier as the requested tier, with rule `answered-tier`. An answer with tier probabilities but neither a tier score nor an answered tier MUST be invalid.

#### Scenario: Answered tier without probabilities
- **WHEN** an answer carries tier `deep` and no tier probabilities
- **THEN** the requested tier is `deep` with rule `answered-tier`

#### Scenario: Zero probabilities and no tier
- **WHEN** an answer carries tier probabilities that are all 0 and no answered tier
- **THEN** the entry is recorded as failed and the next entry is asked

### Requirement: Tier parameter seed
The store SHALL seed the tier cut points `basicMax` / `broadMax` / `frontierMin` of each mode from the `decider-rules` seed and MUST NOT overwrite a stored value when it seeds again. A stored value MUST be refused with `invalid-parameters` unless `broadMax` is given and every given cut is a finite number from 0 to 3, increasing from `basicMax` to `frontierMin`.

#### Scenario: Seed values
- **WHEN** the tier parameters are read after seeding
- **THEN** `budget` is 1.36 / 1.868 / none, `standard` 1.045 / 1.636 / 2.055 and `premium` none / 1.36 / 1.984

#### Scenario: Seeding twice keeps edits
- **WHEN** `broadMax` of `standard` is edited to 1.7 and the store is seeded again
- **THEN** `broadMax` of `standard` is still 1.7

#### Scenario: Cuts out of order are refused
- **WHEN** `basicMax` 1.5 and `broadMax` 1.2 are stored for a mode
- **THEN** the result is `invalid-parameters` and the stored values are unchanged

### Requirement: Model inside the tier
The model of a session decision SHALL be the candidate of the used tier with the highest model probability, the first given candidate on a tie. A candidate outside the used tier MUST NOT be chosen, whatever its probability. When the answer has no model probabilities, the answered model SHALL be used only when its tier is the used tier; otherwise the answer MUST be invalid. When the used tier has only busy models, the answered model SHALL NOT be checked and the result is that of "Used tier on the decider path". No rule SHALL narrow, rank or replace the model inside the tier.

#### Scenario: Highest probability inside the tier
- **WHEN** the tier is `broad`, candidate A (`deep`) has model probability 0.6, B (`broad`) 0.3 and C (`broad`) 0.1
- **THEN** the model is B

#### Scenario: Tie goes to the first given
- **WHEN** the tier is `broad` and the two `broad` candidates B and C both have model probability 0.4, B given first
- **THEN** the model is B

#### Scenario: Answered model outside the tier without probabilities
- **WHEN** the tier is `broad`, the answer has no model probabilities and names a `deep` candidate
- **THEN** the entry is recorded as failed and the next entry is asked

#### Scenario: Answered model in the lower tier after a move
- **WHEN** `emptyTier` is `down`, the requested tier `deep` is empty, and the answer has no model probabilities and names a `broad` candidate
- **THEN** the model is that candidate with used tier `broad` and rule `tier-down`

#### Scenario: Reviewer has no restriction by default
- **WHEN** a reviewer decision's highest model probability in the tier is the implementer's model
- **THEN** the implementer's model is chosen

### Requirement: Visible tier change
A session decision whose used tier differs from the requested tier, by a move up or down or by a rules decision after `empty-tier`, SHALL publish `decider.decided` with the requested and used tier and log a warning naming both tiers. A decision that keeps its requested tier MUST NOT carry a tier in its event.

#### Scenario: Tier move is visible
- **WHEN** a session decision moves from `deep` to `broad`
- **THEN** the `decider.decided` event carries tier `requested` `deep` and `used` `broad`, and a warning naming both tiers is logged

#### Scenario: Move up by the rules is visible
- **WHEN** every entry fails and the rules move from `basic` to `broad`
- **THEN** the record holds rule `tier-up`, the event carries tier `requested` `basic` and `used` `broad`, and a warning is logged

#### Scenario: Rules tier differs from the requested tier
- **WHEN** the requested tier is `broad`, the only candidate is `frontier`, and the rules choose it
- **THEN** the event carries tier `requested` `broad` and `used` `frontier`, and a warning is logged

### Requirement: Answer without a tier
An answer with neither an answered tier nor tier probabilities SHALL be decided by its answered model when that model was offered, with rule `answered-model`, and its effort as in "Effort at creation"; the used tier is the model's tier. An answered model that was not offered MUST make the answer invalid. An answer without a model or without an effort MUST be invalid.

#### Scenario: Model-only answer is accepted
- **WHEN** entry A answers an offered model and an offered effort, with no tier
- **THEN** the decision holds exactly that model, with rule `answered-model` and the model's tier

#### Scenario: Model-only answer with an unoffered model
- **WHEN** entry A answers a model that was not offered and no tier
- **THEN** A is recorded as failed and the next entry is asked

#### Scenario: Answer without an effort
- **WHEN** entry A answers tier probabilities and a model but no effort
- **THEN** A is recorded as failed and the next entry is asked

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

### Requirement: No candidate result
A session decision whose rules thunk returns `no-candidate`, whether every entry failed or the requested tier was empty, or whose used tier has only busy models, SHALL be recorded and published with entry `rules` and the tier data it reached, and returned as an error with code `no-candidate`.

#### Scenario: Empty tier with no rules candidate
- **WHEN** the requested tier is `broad`, the only candidate is `frontier` and the rules thunk returns `no-candidate`
- **THEN** one decision with entry `rules`, the requested tier, the score and the cut points is recorded and published, and the result is an error with code `no-candidate`

#### Scenario: Every entry failed and no rules candidate
- **WHEN** every entry times out and the rules thunk returns `no-candidate`
- **THEN** one decision with entry `rules` and the failed entries is recorded, and the result is an error with code `no-candidate`

#### Scenario: Busy tier records one decision
- **WHEN** entry A answers tier `basic`, whose only eligible model is busy
- **THEN** one decision with entry `rules`, `answeredBy` `A`, requested tier `basic` and no used tier is recorded, and the result is an error with code `no-candidate`

### Requirement: Used tier on the decider path
The used tier of an answer SHALL be found from its requested tier as in `decider-rules` › "Used tier", with the models the session may be offered, free and busy (in fix round 4 those of the round-four offer only), and the project setting `emptyTier`. A move SHALL have rule `tier-up` or `tier-down`. When every model of the used tier is busy, no model SHALL be chosen and the rules MUST NOT be called.

#### Scenario: Down moves to the nearest lower tier
- **WHEN** the requested tier is `deep`, there is no `deep` candidate, `basic` and `broad` candidates exist, and `emptyTier` is `down`
- **THEN** the model is the `broad` candidate with the highest model probability, with rule `tier-down`, requested tier `deep` and used tier `broad`

#### Scenario: Up moves to the nearest higher tier
- **WHEN** the requested tier is `basic`, only `broad` and `deep` candidates exist, and `emptyTier` is `up`
- **THEN** the model is the `broad` candidate with the highest model probability, with rule `tier-up`, requested tier `basic` and used tier `broad`

#### Scenario: Nothing in the preferred direction
- **WHEN** the requested tier is `deep`, only `broad` candidates exist, and `emptyTier` is `up`
- **THEN** a `broad` candidate is chosen with rule `tier-down`

#### Scenario: Round four stays inside the offer
- **WHEN** the requested tier is `broad` in fix round 4 and the round-four offer holds only `deep` models
- **THEN** a `deep` candidate is chosen with rule `tier-up`, whatever `emptyTier` is

#### Scenario: Busy requested tier is waited for
- **WHEN** the requested tier is `basic`, its only eligible model is busy and a `broad` candidate is free
- **THEN** the result is an error with code `no-candidate` and the rules thunk is not called

#### Scenario: Busy tier without model probabilities
- **WHEN** the answer names tier `basic`, whose only eligible model is busy, and a free `broad` model, with no model probabilities
- **THEN** the result is an error with code `no-candidate`, and neither the next entry nor the rules thunk is asked

### Requirement: Answer without a tier to use
When there is no tier to use, the answer SHALL be passed to the rules helper as a failure with code `empty-tier`, and the rules decide. That decision SHALL be recorded with entry `rules`, the answering entry as `answeredBy`, and that answer's probabilities and requested tier.

#### Scenario: Only frontier calls the rules
- **WHEN** the requested tier is `broad` and the only candidate is `frontier`
- **THEN** the rules thunk is called once, and the record holds entry `rules`, `answeredBy` the answering entry, and requested tier `broad`

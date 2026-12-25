## ADDED Requirements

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

## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: Empty tier on the decider path

**Reason**: The setting `allowTierDown` is replaced by `emptyTier`; a move may go up, and a busy tier is waited for.

**Migration**: See "Used tier on the decider path" and "Answer without a tier to use". Callers pass `emptyTier` and the busy tiers.

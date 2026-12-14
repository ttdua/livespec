## MODIFIED Requirements

### Requirement: Model choice by rules
The rules SHALL choose the best usable candidate (fit at least 0.6) of the tier from the cut points. If that tier has none and the project setting `allowTierDown` is on, the nearest lower tier with one SHALL be used; a move MUST NOT go to a higher tier or to `frontier`, and with `allowTierDown` off no move SHALL happen. If no usable candidate is found this way, the same tier order applies ignoring the threshold. The result MUST name its rule (`cut`, `frontier`, `tier-down`, `below-threshold`, `fix-round-four`) and the tier from the cut points; no candidate gives error `no-candidate`, including when the only usable candidate is in a higher tier.

#### Scenario: Best fit in the cut tier
- **WHEN** the cut gives `broad`, and the `broad` candidates have fits 0.7 and 0.9
- **THEN** the one with fit 0.9 is chosen with rule `cut`

#### Scenario: Tier moves down, never to frontier
- **WHEN** `allowTierDown` is on, the cut gives `deep`, no `deep` candidate is usable, a `frontier` candidate fits 0.9 and a `broad` one fits 0.7
- **THEN** the `broad` candidate is chosen with rule `tier-down`

#### Scenario: No move with tier down off
- **WHEN** `allowTierDown` is off, the cut gives `deep`, the only `deep` candidate fits 0.4 and a `broad` one fits 0.9
- **THEN** the `deep` candidate is chosen with rule `below-threshold`

#### Scenario: Empty tier with tier down off
- **WHEN** `allowTierDown` is off, the cut gives `deep` and there is no `deep` candidate
- **THEN** the result is an error with code `no-candidate`

#### Scenario: Cut gives frontier
- **WHEN** the cut gives `frontier` and a usable `frontier` candidate exists
- **THEN** it is chosen with rule `frontier`

#### Scenario: Only frontier candidates outside a frontier cut
- **WHEN** the cut gives `broad` and every candidate is `frontier`
- **THEN** the result is an error with code `no-candidate`

#### Scenario: Tier moves up when nothing below fits
- **WHEN** `allowTierDown` is on, the cut gives `basic` and the only usable candidate is `deep`
- **THEN** the result is an error with code `no-candidate`

#### Scenario: Nothing reaches the threshold
- **WHEN** `allowTierDown` is on and every candidate has fit below 0.6
- **THEN** the best candidate in the tier order (the cut tier, then lower tiers) is chosen with rule `below-threshold`

### Requirement: Reviewer avoids the implementer's model
For a reviewer or verifier, the rules MUST remove the model that implemented the work from the candidates when any other candidate remains.

#### Scenario: Reviewer avoids the implementer's model
- **WHEN** a reviewer's best candidate is the model that implemented the work and another usable candidate of the same tier exists
- **THEN** the other candidate is chosen

#### Scenario: Verifier avoids the implementer's model even below the threshold
- **WHEN** a verifier's candidates in its cut tier are the implementer's model with fit 0.9 and another model with fit 0.4
- **THEN** the other model is chosen with rule `below-threshold`

#### Scenario: Reviewer keeps the only model
- **WHEN** the implementer's model is the reviewer's only candidate
- **THEN** it is chosen

#### Scenario: No candidate
- **WHEN** the candidate list is empty
- **THEN** the result is an error with code `no-candidate`

### Requirement: Frontier only by the cut
A `frontier` candidate SHALL be chosen only when the cut gives `frontier` (or in fix round 4); every tier move, with or without the threshold, MUST skip `frontier`.

#### Scenario: Frontier is not a move target
- **WHEN** `allowTierDown` is on, the cut gives `deep`, and the only candidates are one `frontier` model with fit 0.9 and one `broad` model with fit 0.4
- **THEN** the `broad` candidate is chosen with rule `below-threshold`

### Requirement: Effort adjustments
After the work effort, the rules SHALL apply in order: risky work is raised to at least `high`; a model chosen by rule `tier-down` or `below-threshold` raises effort to `xhigh`; effort is capped at `xhigh`. The rules MUST NOT produce `low` except by the clamp to the model. The result MUST name the last step that changed the effort: `risk-floor`, `fallback-move` or `clamp`, or `work` when none did.

#### Scenario: Risk floor
- **WHEN** a low unit is marked risky
- **THEN** the effort is `high` with rule `risk-floor`

#### Scenario: Fallback move raises effort
- **WHEN** a medium unit's model is chosen by rule `tier-down`
- **THEN** the effort is `xhigh` with rule `fallback-move`

#### Scenario: Never max
- **WHEN** any work is decided by the rules outside fix round 5 on a model that offers `xhigh`
- **THEN** the effort is not `max`

#### Scenario: Risk floor that changes nothing
- **WHEN** a high unit is marked risky
- **THEN** the effort is `xhigh` with rule `work`

### Requirement: Rules session decision
A rules session decision SHALL take the project setting `allowTierDown` and return:
- the chosen model, the effort, and a reason starting with `rules:`;
- the model rule and the effort rule;
- the tier from the cut points (the requested tier) and the chosen candidate's tier and fit;
- the launch's knowledge score;
- whether the cut points came from the `seed` or the `window`;
- whether the effort was clamped.

It MUST be computed from its inputs only, so the same inputs always give the same decision.

#### Scenario: Decision is complete and repeatable
- **WHEN** the same implementer launch is decided twice with the same candidates, score window and `allowTierDown`
- **THEN** both decisions are equal and carry model, effort, rule, effort rule, requested tier, tier, fit, knowledge score, cut-point source and clamp flag

#### Scenario: Tier move is reported
- **WHEN** `allowTierDown` is on and the cut gives `deep` but the model comes from `broad`
- **THEN** the decision carries requested tier `deep`, tier `broad` and rule `tier-down`

### Requirement: Rules run only without a decider answer
The rules SHALL be reached through one caller helper. The helper MUST return a valid decider answer unchanged, with source `decider`, without invoking the rules. Only a failure SHALL invoke the rules, with source `rules`; a failure is a failed decider call, or a valid session answer whose requested tier has no usable candidate under `allowTierDown`, which the caller passes to the helper as a failure with code `empty-tier`.

#### Scenario: Decider answered
- **WHEN** the helper gets a successful decider answer
- **THEN** it returns that answer with source `decider`, and the rules function is never called

#### Scenario: Decider failed
- **WHEN** the helper gets a failure with code `timeout`
- **THEN** it calls the rules once and returns their result with source `rules`

#### Scenario: Empty tier
- **WHEN** the helper gets a failure with code `empty-tier`
- **THEN** it calls the rules once and returns their result with source `rules`

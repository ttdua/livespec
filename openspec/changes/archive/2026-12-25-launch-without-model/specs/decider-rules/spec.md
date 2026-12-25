## ADDED Requirements

### Requirement: Used tier
The rules SHALL use the tier from the cut points when it has a candidate, free or busy. When it has none, they SHALL use the nearest tier with a candidate in the direction of the project setting `emptyTier` (`up` or `down`), else the nearest one in the other direction. A move MUST NOT go to `frontier`. With no tier to use, or when every candidate of the used tier is busy, the result SHALL be an error with code `no-candidate`. Fix round 4 SHALL follow "Fix round four by rules" instead.

#### Scenario: Tier moves down, never to frontier
- **WHEN** `emptyTier` is `down`, the cut gives `deep`, there is no `deep` candidate, a `frontier` candidate fits 0.9 and a `broad` one fits 0.7
- **THEN** the `broad` candidate is chosen with rule `tier-down`

#### Scenario: Only frontier candidates outside a frontier cut
- **WHEN** the cut gives `broad` and every candidate is `frontier`
- **THEN** the result is an error with code `no-candidate`

#### Scenario: Empty tier moves up
- **WHEN** `emptyTier` is `up`, the cut gives `basic` and the candidates are `broad` and `deep`
- **THEN** the `broad` candidate is chosen with rule `tier-up`

#### Scenario: Setting picks the direction
- **WHEN** the cut gives `broad` and the candidates are `basic` and `deep`
- **THEN** with `emptyTier` `up` the `deep` candidate is chosen with rule `tier-up`, and with `down` the `basic` one with rule `tier-down`

#### Scenario: Other direction as a last resort
- **WHEN** `emptyTier` is `up`, the cut gives `deep` and the candidates are `basic` and `broad`; and `emptyTier` is `down`, the cut gives `basic` and the candidates are `broad` and `deep`
- **THEN** the `broad` candidate is chosen in both cases, with rule `tier-down` in the first and `tier-up` in the second

#### Scenario: Weak fit does not leave the tier
- **WHEN** the cut gives `deep`, the only `deep` candidate fits 0.4 and a `broad` one fits 0.9
- **THEN** the `deep` candidate is chosen with rule `below-threshold`, whatever `emptyTier` is

#### Scenario: Busy tier is not empty
- **WHEN** `emptyTier` is `up`, the cut gives `basic`, the only `basic` candidate is busy and a `broad` one is free
- **THEN** the result is an error with code `no-candidate`

#### Scenario: Busy target of a move is waited for
- **WHEN** `emptyTier` is `up`, the cut gives `basic`, there is no `basic` candidate, the only `broad` one is busy and a `deep` one is free
- **THEN** the result is an error with code `no-candidate`

### Requirement: Model choice in the used tier
Inside the used tier the rules SHALL choose the best usable free candidate (fit at least 0.6), else the best free one. The result MUST name the tier from the cut points and its rule: `tier-up` or `tier-down` for a move, whatever the fit; `cut` or `frontier` inside the tier from the cut points; `below-threshold` there for a fit under 0.6; and `fix-round-four` in round 4.

#### Scenario: Best fit in the cut tier
- **WHEN** the cut gives `broad`, and the `broad` candidates have fits 0.7 and 0.9
- **THEN** the one with fit 0.9 is chosen with rule `cut`

#### Scenario: Cut gives frontier
- **WHEN** the cut gives `frontier` and a usable `frontier` candidate exists
- **THEN** it is chosen with rule `frontier`

#### Scenario: Nothing reaches the threshold
- **WHEN** the cut gives `broad` and its two candidates fit 0.3 and 0.5
- **THEN** the one with fit 0.5 is chosen with rule `below-threshold`

## MODIFIED Requirements

### Requirement: Frontier only by the cut
A `frontier` candidate SHALL be chosen only when the cut gives `frontier` (or in fix round 4); every tier move, in either direction, MUST skip `frontier`.

#### Scenario: Frontier is not a move target
- **WHEN** `emptyTier` is `up`, the cut gives `deep`, and the only candidates are one `frontier` model with fit 0.9 and one `broad` model with fit 0.4
- **THEN** the `broad` candidate is chosen with rule `tier-down`

### Requirement: Reviewer avoids the implementer's model
The session rules input SHALL carry `reviewerIndependence`, the app setting of that name. For a reviewer or verifier with `reviewerIndependence` on, the rules MUST remove the model that implemented the work from the candidates, free and busy, when another candidate is in a tier that "Used tier" can use, and keep it otherwise. With `reviewerIndependence` off, the rules MUST NOT remove it: the implementer's model is an ordinary candidate, chosen by fit, tier and cost as for every other role. Every other role ignores the setting.

#### Scenario: Reviewer avoids the implementer's model
- **WHEN** `reviewerIndependence` is on, a reviewer's best candidate is the model that implemented the work and another usable candidate of the same tier exists
- **THEN** the other candidate is chosen

#### Scenario: Verifier avoids the implementer's model even below the threshold
- **WHEN** `reviewerIndependence` is on and a verifier's candidates in its cut tier are the implementer's model with fit 0.9 and another model with fit 0.4
- **THEN** the other model is chosen with rule `below-threshold`

#### Scenario: Reviewer keeps the only model
- **WHEN** `reviewerIndependence` is on and the implementer's model is the reviewer's only candidate
- **THEN** it is chosen

#### Scenario: Reviewer may use the implementer's model when independence is off
- **WHEN** `reviewerIndependence` is off, a reviewer's best candidate is the model that implemented the work and another usable candidate of the same tier exists
- **THEN** the implementer's model is chosen

#### Scenario: Verifier may use the implementer's model when independence is off
- **WHEN** `reviewerIndependence` is off and a verifier's candidates in its cut tier are the implementer's model with fit 0.9 and another model with fit 0.4
- **THEN** the implementer's model is chosen with rule `cut`

#### Scenario: Other roles ignore the setting
- **WHEN** `reviewerIndependence` is on and an implementer session is decided with the same candidates and the same work as with it off
- **THEN** both decisions choose the same model

#### Scenario: No candidate
- **WHEN** the candidate list is empty
- **THEN** the result is an error with code `no-candidate`

#### Scenario: Reviewer moves to another tier rather than use the implementer's model
- **WHEN** `reviewerIndependence` is on, `emptyTier` is `up`, the cut gives `broad`, the only `broad` candidate is the implementer's model and a `deep` one exists
- **THEN** the `deep` candidate is chosen with rule `tier-up`

#### Scenario: Implementer's model is kept when only frontier remains
- **WHEN** `reviewerIndependence` is on, the cut gives `broad`, and the candidates are the implementer's `broad` model with fit 0.8 and a `frontier` one
- **THEN** the implementer's model is chosen with rule `cut`

#### Scenario: Busy other model is waited for
- **WHEN** `reviewerIndependence` is on, the cut gives `broad`, the implementer's `broad` model is free and the only other `broad` model is busy
- **THEN** the result is an error with code `no-candidate`

### Requirement: Effort adjustments
After the work effort, the rules SHALL apply in order: risky work is raised to at least `high`; a model chosen by rule `tier-down` or `below-threshold` raises effort to `xhigh`, and one chosen by rule `tier-up` does not, whatever its fit; effort is capped at `xhigh`. The rules MUST NOT produce `low` except by the clamp to the model. The result MUST name the last step that changed the effort: `risk-floor`, `fallback-move` or `clamp`, or `work` when none did.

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

#### Scenario: Move up keeps the effort
- **WHEN** a low unit's model is chosen by rule `tier-up` with fit 0.4
- **THEN** the effort is `medium` with rule `work`

### Requirement: Rules session decision
A rules session decision SHALL take the project setting `emptyTier` and the busy candidates, and return:
- the chosen model, the effort, and a reason starting with `rules:`;
- the model rule and the effort rule;
- the tier from the cut points (the requested tier) and the chosen candidate's tier and fit;
- the launch's knowledge score;
- whether the cut points came from the `seed` or the `window`;
- whether the effort was clamped.

It MUST be computed from its inputs only, so the same inputs always give the same decision.

#### Scenario: Decision is complete and repeatable
- **WHEN** the same implementer launch is decided twice with the same candidates, score window and `emptyTier`
- **THEN** both decisions are equal and carry model, effort, rule, effort rule, requested tier, tier, fit, knowledge score, cut-point source and clamp flag

#### Scenario: Tier move is reported
- **WHEN** `emptyTier` is `down` and the cut gives `deep` but the model comes from `broad`
- **THEN** the decision carries requested tier `deep`, tier `broad` and rule `tier-down`

### Requirement: Rules run only without a decider answer
The rules SHALL be reached through one caller helper. The helper MUST return a valid decider answer unchanged, with source `decider`, without invoking the rules. Only a failure SHALL invoke the rules, with source `rules`; a failure is a failed decider call, or a valid session answer for which "Used tier" finds no tier to use, which the caller passes to the helper as a failure with code `empty-tier`.

#### Scenario: Decider answered
- **WHEN** the helper gets a successful decider answer
- **THEN** it returns that answer with source `decider`, and the rules function is never called

#### Scenario: Decider failed
- **WHEN** the helper gets a failure with code `timeout`
- **THEN** it calls the rules once and returns their result with source `rules`

#### Scenario: Empty tier
- **WHEN** the helper gets a failure with code `empty-tier`
- **THEN** it calls the rules once and returns their result with source `rules`

## REMOVED Requirements

### Requirement: Model choice by rules

**Reason**: The setting `allowTierDown` is replaced by `emptyTier`; a tier is left only when it has no candidate, in both directions.

**Migration**: See "Used tier" and "Model choice in the used tier". Callers pass `emptyTier` and the busy candidates.

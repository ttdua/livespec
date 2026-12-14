## MODIFIED Requirements

### Requirement: Reviewer avoids the implementer's model
The session rules input SHALL carry `reviewerIndependence`, the app setting of that name. For a reviewer or verifier with `reviewerIndependence` on, the rules MUST remove the model that implemented the work from the candidates when any other candidate remains, and keep it when it is the only one. With `reviewerIndependence` off, the rules MUST NOT remove it: the implementer's model is an ordinary candidate, chosen by fit, tier and cost as for every other role. Every other role ignores the setting.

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

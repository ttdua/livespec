## MODIFIED Requirements

### Requirement: Unit rounds
Workflow metrics SHALL derive from `unit.attempt-finished` facts the first-attempt green rate (units whose round 1 is green over units with a round 1) and the rounds per unit (the highest round of each unit, averaged). They SHALL also report them per model and tier of each round's builder, per builder effort and per builder tier: the builder is the first record of the unit in that round, by instant then id, with role `implementer` or `main`; a round without one counts under no model, no effort and no tier. For the unit count, the findings per unit review and the mean cost per unit, a unit belongs to the group of its round-1 builder. Each group per builder effort and per builder tier SHALL carry its number of units, the findings per unit review (the mean of `findings` over the `review.finished` facts of its units that carry a `unitId`) and the mean cost per unit of its units as a cost summary, partial or unpriced when some records are unpriced, as for other costs.

#### Scenario: First attempt green rate
- **WHEN** U1 finishes round 1 green, U2 finishes round 1 red and round 2 green
- **THEN** the first-attempt green rate is 0.5 and the rounds per unit is 1.5

#### Scenario: Rates per builder model
- **WHEN** U1's round-1 implementer uses model M1 and its reviewer M3, and it finishes green, and U2's round-1 implementer uses M2 and it finishes red
- **THEN** the first-attempt green rate is 1 for M1 and 0 for M2, and M3 has no rate

#### Scenario: Rates per builder effort and tier
- **WHEN** U1's round-1 implementer runs at effort `medium` on a `broad` model and finishes green, and U2's at effort `high` on a `deep` model and finishes red
- **THEN** effort `medium` has 1 unit at first-attempt green 1, effort `high` 1 unit at 0, tier `broad` 1 unit at 1 and tier `deep` 1 unit at 0

#### Scenario: Findings and cost per builder group
- **WHEN** U1 (builder effort `medium`) has a unit review with 2 findings and records costing 3 USD, and U2 (builder effort `medium`) has a unit review with 0 findings and records costing 1 USD
- **THEN** effort `medium` has 2 units, findings per unit review 1 and mean cost per unit 2 USD

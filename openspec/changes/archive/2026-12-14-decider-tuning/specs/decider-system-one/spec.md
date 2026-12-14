## MODIFIED Requirements

### Requirement: Recorded decisions and events
Each decision SHALL be stored with its change (when it has one), kind (`session`, `effort`, `build-mode` or `scoring`), request id, instant, answering entry or `rules`, failed entries in the order tried, the answer and the reason; for a session or effort decision the project mode of its context; for a session decision the session role of its request; for an effort decision of a milestone the milestone kind (`phase`, `gate` or `answer`); for an effort decision the probabilities, score, cut points, margin and level used; and for a session decision the tier and effort data that `decider-tier-scoring` lists. After the record is stored the service SHALL publish one `decider.decided` event with `decision`, `entry` and `failedEntries`, the requested and used tier when a session decision moved to another tier, and the project id supplied by the caller. A failing bus MUST NOT fail the decision, and a failure to store the record MUST fail it with an error. The store SHALL read, for one mode, the latest session decisions up to a limit and the effort decisions of those sessions, in a fixed number of queries, in time order.

#### Scenario: Decision recorded and published
- **WHEN** entry B answers a session request after A timed out
- **THEN** one record holds entry `B` and failed entries `["A"]`, and the bus received one `decider.decided` with `decision` `session`, `entry` `B` and `failedEntries` `["A"]`

#### Scenario: Rules decision is published
- **WHEN** every entry fails and the rules decide
- **THEN** the event carries entry `rules` and all failed entries in order

#### Scenario: Effort record keeps the data for tuning
- **WHEN** an effort decision is recorded from an answer with probabilities
- **THEN** the record holds the probabilities, the score, the cut points and margin used, and the level

#### Scenario: Records keep mode, role and milestone kind
- **WHEN** an implementer session decision in mode `budget` and an effort decision of a `phase` milestone in mode `standard` are recorded
- **THEN** the first record holds mode `budget` and role `implementer`, and the second mode `standard` and milestone kind `phase`

#### Scenario: Decisions of a mode in one query
- **WHEN** the decisions of mode `standard` are read with limit 500 against 10 and against 2000 stored session decisions, each session with 10 effort decisions, with a counting store
- **THEN** both reads use the same number of queries, and the second returns the latest 500 session decisions of `standard` with all their effort decisions, in time order

#### Scenario: Failing bus does not fail the decision
- **WHEN** the bus rejects the publish
- **THEN** the decision is still returned and recorded

#### Scenario: Event without a tier move
- **WHEN** a session decision uses the tier it requested
- **THEN** its `decider.decided` event carries no tier

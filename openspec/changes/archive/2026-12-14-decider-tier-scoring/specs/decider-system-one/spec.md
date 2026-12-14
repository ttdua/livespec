## MODIFIED Requirements

### Requirement: Valid answer is final
The service SHALL ask each entry once through `DeciderPort`. An entry that times out, fails, is unavailable or answers invalidly MUST be recorded as failed and the next entry asked. The first valid answer MUST be the decision: no rule runs before it to narrow, score or pre-pick, and none runs after it to raise, cap or replace it. For a session decision the tier, the model inside the tier and the effort SHALL be derived from the valid answer as `decider-tier-scoring` defines, which is part of the decider's decision, not a rule; the rules thunk given by the caller MUST be called only when every entry failed, none is enabled, or the decided tier has no usable candidate as `decider-tier-scoring` defines, and then once. For a build-mode decision the rules thunk MUST be called only when every entry failed or none is enabled, once, and its result is the decision with entry `rules`. An effort re-decision and a scoring MUST NOT call rules: their failure is defined by their own requirements.

#### Scenario: Timeout falls through to the next entry
- **WHEN** entry A times out and entry B answers with an offered model and effort
- **THEN** the decision is B's answer, entry `B`, `failedEntries` `["A"]`, and the rules thunk is never called

#### Scenario: All entries fail
- **WHEN** entries A and B both time out
- **THEN** the rules thunk is called once, the decision comes from the rules with entry `rules` and `failedEntries` `["A","B"]`

#### Scenario: No entry enabled
- **WHEN** the list holds no enabled entry
- **THEN** the rules thunk is called once and `failedEntries` is empty

#### Scenario: Unoffered model is rejected
- **WHEN** entry A answers a session request with a model that was not offered and entry B answers with an offered model
- **THEN** A is recorded as failed, the decision is B's, and the unoffered model is never returned

#### Scenario: Unoffered effort is rejected
- **WHEN** entry A answers with an effort that was not offered
- **THEN** A is recorded as failed and the next entry is asked

#### Scenario: No rule after a valid answer
- **WHEN** entry A answers a session request with an offered model and effort and no tier, and the rules would choose otherwise
- **THEN** the decision holds exactly A's model and effort, and the rules thunk is never called

### Requirement: Request context
A session decision request SHALL carry the work profile (role, phase and tag needs), the project mode with its target mix, whether frontier is allowed, risk signals, the attempt number, the models already tried, the model that implemented the work under review, the eligible candidates with tier, tag scores and cost, the offered efforts, and the offered tiers. The request SHALL ask three questions, each answerable with probabilities over its options: `tier` over the offered tiers, `model` over the candidates, and `effort` over the offered efforts. The offered efforts SHALL be the efforts the model supports, restricted to `low`, `medium`, `high` and `xhigh`; `max` is never offered to a decider and is set only by the fix-loop round-5 policy, which uses `max` only when the model supports it and otherwise its highest supported level. The service MUST NOT narrow or reorder the candidates it was given, and the risk signals SHALL only be sent as context.

#### Scenario: Offered efforts end at xhigh
- **WHEN** a session request is built for a model that supports `low`, `high`, `xhigh` and `max`
- **THEN** the efforts sent to the decider are `low`, `high` and `xhigh`

#### Scenario: Candidates pass through unchanged
- **WHEN** three candidates are given to the service
- **THEN** the request sent to each entry lists the same three candidates in the same order with their tier, scores and cost

#### Scenario: Three questions are asked
- **WHEN** a session request is sent to a System One entry for a project with frontier off
- **THEN** it asks `tier` with options `basic`, `broad` and `deep`, `model` with one option per candidate, and `effort` with the offered efforts

#### Scenario: Probabilities are read from the answer
- **WHEN** a System One entry answers the three questions with a choice and probabilities each
- **THEN** the decision answer holds the tier, model and effort probabilities

### Requirement: Effort level from cut points
The score mapping is part of the decider's decision, not a rule that overrides it. It SHALL apply to an effort decision (kind `effort`) and to the effort of a session decision. The level SHALL be taken from the score and the cut points `lowMax`, `mediumMax` and `highMax` of the project mode: `low` at or below `lowMax`, otherwise `medium` at or below `mediumMax`, otherwise `high` at or below `highMax`, otherwise `xhigh`. For an effort decision, a current level of `max` or one the request did not offer SHALL be treated as `xhigh` for this comparison, and when the mapped level is below the session's current level, the score MUST also be at most the upper cut of the target level minus `lowerMargin`, otherwise the current level is kept. A session decision has no current level, so no lowering check applies. A level that the request did not offer MUST be replaced by the nearest offered level, the lower one on a tie, before the lowering check. An answer without a score SHALL use its own level as is. The cut points and the margin MUST come from stored parameters, not from constants in the logic.

#### Scenario: Seed cut points
- **WHEN** no parameter was edited and scores 0.3, 0.7, 1.5 and 2.5 are mapped in mode `standard`
- **THEN** the levels are `low`, `medium`, `high` and `xhigh`

#### Scenario: Score at a cut goes to the lower level
- **WHEN** the score is exactly 0.38 with the seed cut points
- **THEN** the level is `low`

#### Scenario: Lowering needs the margin
- **WHEN** the current level is `high`, the score is 0.95 (target `medium`, upper cut 0.98) and `lowerMargin` is 0.1
- **THEN** the level stays `high`; with score 0.85 (at most 0.98 − 0.1) it becomes `medium`

#### Scenario: Raising has no margin
- **WHEN** the current level is `low` and the score is 1.44
- **THEN** the level is `high`

#### Scenario: Edited parameters are used
- **WHEN** `highMax` is stored as 2.2 and the score is 2.0
- **THEN** the level is `high`, where the seed cut points would give `xhigh`

#### Scenario: Level without a score
- **WHEN** an answer carries effort `high` and no probabilities
- **THEN** the level is `high`, with no score

#### Scenario: Unoffered level is moved to the nearest
- **WHEN** the score maps to `medium` and only `low`, `high` and `xhigh` are offered
- **THEN** the level is `low`

#### Scenario: Session decision has no margin
- **WHEN** a session decision's effort score is 0.95 in mode `standard` with the seed parameters
- **THEN** the effort is `medium`

### Requirement: Recorded decisions and events
Each decision SHALL be stored with its change (when it has one), kind (`session`, `effort`, `build-mode` or `scoring`), request id, instant, answering entry or `rules`, failed entries in the order tried, the answer and the reason; for an effort decision the probabilities, score, cut points, margin and level used; and for a session decision the tier and effort data that `decider-tier-scoring` lists. After the record is stored the service SHALL publish one `decider.decided` event with `decision`, `entry` and `failedEntries`, the requested and used tier when a session decision moved to another tier, and the project id supplied by the caller. A failing bus MUST NOT fail the decision, and a failure to store the record MUST fail it with an error.

#### Scenario: Decision recorded and published
- **WHEN** entry B answers a session request after A timed out
- **THEN** one record holds entry `B` and failed entries `["A"]`, and the bus received one `decider.decided` with `decision` `session`, `entry` `B` and `failedEntries` `["A"]`

#### Scenario: Rules decision is published
- **WHEN** every entry fails and the rules decide
- **THEN** the event carries entry `rules` and all failed entries in order

#### Scenario: Effort record keeps the data for tuning
- **WHEN** an effort decision is recorded from an answer with probabilities
- **THEN** the record holds the probabilities, the score, the cut points and margin used, and the level

#### Scenario: Failing bus does not fail the decision
- **WHEN** the bus rejects the publish
- **THEN** the decision is still returned and recorded

#### Scenario: Event without a tier move
- **WHEN** a session decision uses the tier it requested
- **THEN** its `decider.decided` event carries no tier

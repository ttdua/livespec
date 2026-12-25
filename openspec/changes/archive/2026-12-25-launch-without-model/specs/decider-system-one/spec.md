## MODIFIED Requirements

### Requirement: Valid answer is final
The service SHALL ask each entry once through `DeciderPort`. An entry that times out, fails, is unavailable or answers invalidly MUST be recorded as failed and the next entry asked. The first valid answer MUST be the decision: no rule runs before it to narrow, score or pre-pick, and none runs after it to raise, cap or replace it. For a session decision the tier, the model inside the tier and the effort SHALL be derived from the valid answer as `decider-tier-scoring` defines, and the effort of a session or effort decision SHALL then pass the risk floor of "Risk floor"; both are part of the decider's decision, not rules; the rules thunk given by the caller MUST be called only when every entry failed, none is enabled, or the answer leaves no tier to use as `decider-tier-scoring` defines, and then once. A valid session answer whose used tier has only busy models SHALL end as `no-candidate` without the rules thunk, so the launch waits for that tier. For a build-mode decision the rules thunk MUST be called only when every entry failed or none is enabled, once, and its result is the decision with entry `rules`. An effort re-decision and a scoring MUST NOT call rules: their failure is defined by their own requirements.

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
- **WHEN** entry A answers a session request with no risk signal and no risk answer, with an offered model and effort and no tier, and the rules would choose otherwise
- **THEN** the decision holds exactly A's model and effort, and the rules thunk is never called

#### Scenario: Risk floor is not a rule
- **WHEN** entry A answers a session request carrying the risk signal `migration` with effort `low` and no probabilities
- **THEN** the decision is A's with effort `high`, and the rules thunk is never called

#### Scenario: Busy tier does not call the rules
- **WHEN** entry A answers tier `basic`, whose only eligible model is busy, while a `broad` model is free
- **THEN** the result is `no-candidate`, the next entry is not asked and the rules thunk is never called

### Requirement: Risk block
The effort data of each session or effort decision answered by an entry SHALL hold a risk block: the signals sent, the risk probabilities answered, the threshold, and, only when the floor raised the effort, the level before it and the cause (`signal`, `answer` or `signal-and-answer`). The recorded effort score MUST stay the score before the floor. A rules decision reached after an answer holds no risk block. A stored signal name that is not in `RISK_SIGNALS` SHALL be dropped on read.

#### Scenario: Floor cause from both
- **WHEN** a session request carries the signal `migration` and the answer maps to `low` with `risk:security` 0.9
- **THEN** the risk block records floor from `low` with cause `signal-and-answer`

#### Scenario: Block without a floor
- **WHEN** a session request carries no signal and the answer maps to `medium` with both risk answers 0.2
- **THEN** the risk block holds no signal, both probabilities, threshold 0.7 and no floor

#### Scenario: Retired signal name is dropped on read
- **WHEN** a stored decision's risk block holds the signals `retired-signal` and `migration`
- **THEN** it reads back with the signals `["migration"]`

#### Scenario: Rules after an empty tier hold no risk block
- **WHEN** entry A answers a session request carrying the signal `migration`, its only candidate is `frontier` while a lower tier is requested, and the rules decide
- **THEN** the record holds entry `rules`, `answeredBy` `A`, and no risk block

#### Scenario: Effort decision records its risk answers
- **WHEN** an effort decision of a session at `medium` with no signal is answered with a score that maps to `medium`, `risk:irreversible` 0.2 and `risk:security` 0.9
- **THEN** its risk block holds no signal, both probabilities, threshold 0.7 and floor from `medium` with cause `answer`

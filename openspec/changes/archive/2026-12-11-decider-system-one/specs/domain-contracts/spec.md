## MODIFIED Requirements

### Requirement: Decider decisions
`DeciderPort` SHALL offer four decisions, each identified by a request id: a session decision answered with a candidate model, an effort and a reason; an effort decision for a running session, answered with an effort, a reason and, when the decider gives one, a probability from 0 to 1 for each offered effort (`probabilities`); a build-mode decision for a unit; and a model scoring answered with a tier, a score from 0 to 1 per capability tag and trait, the `effort-change-breaks-cache` trait (true, false, or absent when the decider gives no opinion) and a reason.

#### Scenario: Valid session answer is returned
- **WHEN** the decider's backend answers a session request with an offered candidate and an offered effort
- **THEN** the result is `ok` with that model, effort and reason

#### Scenario: Build-mode answer is returned
- **WHEN** the backend answers a build-mode request with `subagent`
- **THEN** the result is `ok` with build mode `subagent`

#### Scenario: Scoring answer is returned
- **WHEN** the backend answers a scoring request with a tier and a score for every tag and trait
- **THEN** the result is `ok` with that tier and those scores

#### Scenario: Scoring carries the cache-breaking trait
- **WHEN** the backend answers a scoring request with `effortChangeBreaksCache: true`, and another without the field
- **THEN** the first result is `ok` with the trait true, and the second is `ok` without the trait

#### Scenario: Effort answer carries probabilities
- **WHEN** the backend answers an effort request offering `low`, `medium` and `high` with effort `medium` and probabilities `low` 0.2, `medium` 0.5 and `high` 0.3, and another answer without `probabilities`
- **THEN** the first result is `ok` with those probabilities, and the second is `ok` without them

#### Scenario: Fake returns the probabilities
- **WHEN** the scripted decider is arranged with an effort answer that carries probabilities and is asked for that effort
- **THEN** the result holds the same probabilities, as a copy that does not share the arranged object

### Requirement: Decider answer validation
A successful decision MUST name only a candidate and an effort that its request offered, and a scoring MUST score every tag and trait within 0 to 1; any other answer MUST be returned as an error with code `invalid-answer`. When an effort answer carries `probabilities`, its keys MUST be exactly the offered efforts and each value MUST be a finite number from 0 to 1; otherwise the answer is invalid. `DeciderPort` failures SHALL use only the codes `timeout`, `unavailable` and `invalid-answer`.

#### Scenario: Answer naming an unoffered model is invalid
- **WHEN** the backend answers a session request with a model that is not among the candidates
- **THEN** the result is an error with code `invalid-answer`

#### Scenario: Answer naming an unoffered effort is invalid
- **WHEN** the backend answers a session or effort request with an effort the request did not offer
- **THEN** the result is an error with code `invalid-answer`

#### Scenario: Out-of-set values are invalid
- **WHEN** the backend answers a scoring request with a tier that is not a model tier or a cache-breaking trait that is present and not a boolean (for example `"unknown"`), or a build-mode request with a value that is not a build mode
- **THEN** the result is an error with code `invalid-answer`

#### Scenario: Incomplete scoring is invalid
- **WHEN** the backend answers a scoring request without a score for one of the 18 tags and traits, or with a score outside 0 to 1
- **THEN** the result is an error with code `invalid-answer`

#### Scenario: Invalid probabilities are invalid
- **WHEN** the backend answers an effort request offering `low` and `high` with probabilities that miss `high`, name an unoffered effort, or hold a value above 1
- **THEN** the result is an error with code `invalid-answer`

#### Scenario: Timeout is a value
- **WHEN** the backend does not answer within its timeout
- **THEN** the result is an error with code `timeout`

## MODIFIED Requirements

### Requirement: Decider decisions
`DeciderPort` SHALL offer four decisions, each identified by a request id: a session decision answered with a candidate model, an effort and a reason; an effort decision for a running session; a build-mode decision for a unit; and a model scoring answered with a tier, a score from 0 to 1 per capability tag and trait, the `effort-change-breaks-cache` trait (true, false, or absent when the decider gives no opinion) and a reason.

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

### Requirement: Decider answer validation
A successful decision MUST name only a candidate and an effort that its request offered, and a scoring MUST score every tag and trait within 0 to 1; any other answer MUST be returned as an error with code `invalid-answer`. `DeciderPort` failures SHALL use only the codes `timeout`, `unavailable` and `invalid-answer`.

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

#### Scenario: Timeout is a value
- **WHEN** the backend does not answer within its timeout
- **THEN** the result is an error with code `timeout`

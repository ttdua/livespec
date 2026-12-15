## MODIFIED Requirements

### Requirement: Decider decisions
`DeciderPort` SHALL offer four decisions, each identified by a request id: a session decision answered with a candidate model, an effort and a reason, and, when the decider gives them, an answered tier (`tier`) and a probability from 0 to 1 for each offered tier (`tierProbabilities`, keyed by tier), for each candidate (`modelProbabilities`, in candidate order) and for each offered effort (`effortProbabilities`); a session request SHALL carry its offered tiers and SHALL accept an optional work brief (a structured object) and optional work facts (difficulty, files, fix round, persona, risk, priority), which the decider reads as context only; an effort decision for a running session, answered with an effort, a reason and, when the decider gives one, a probability from 0 to 1 for each offered effort (`probabilities`); a build-mode decision for a unit; and a model scoring answered with a tier, a score from 0 to 1 per capability tag and trait, the `effort-change-breaks-cache` trait (true, false, or absent when the decider gives no opinion) and a reason.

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

#### Scenario: Session answer carries probabilities
- **WHEN** the backend answers a session request offering tiers `basic`, `broad` and `deep` and two candidates with tier probabilities 0.2, 0.5 and 0.3, model probabilities 0.7 and 0.3 and effort probabilities over the offered efforts, and another answer without probabilities
- **THEN** the first result is `ok` with those probabilities in the same keys and order, and the second is `ok` without them

#### Scenario: Fake returns the session probabilities
- **WHEN** the scripted decider is arranged with a session answer that carries a tier and tier, model and effort probabilities and is asked for that session
- **THEN** the result holds the same tier and probabilities, as a copy that does not share the arranged object

#### Scenario: Fake keeps the brief of a session request
- **WHEN** the scripted decider is asked for a session with a work brief and work facts
- **THEN** the request it recorded holds the same brief and facts

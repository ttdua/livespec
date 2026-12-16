## MODIFIED Requirements

### Requirement: Request context
A session decision request SHALL carry the work profile (role, phase and tag needs), the work facts when the caller gives them (difficulty, at most the first 50 files, the fix round in words, persona, risk and priority), the work brief when the caller gives one, as a structured object, the project mode, whether frontier is allowed, the risk signals the caller derived, each sent as its name and its meaning as `decider-rules` › "Risk signals from files" defines (never the paths that matched), the attempt number, the models already tried, the model that implemented the work under review, the app setting `reviewerIndependence` (whether the user wants a reviewer or verifier to avoid that model; absent from the caller's context means `false`), the eligible candidates, the offered efforts, and the offered tiers. Each candidate SHALL be sent with its tier, its tag scores, the source of its scores (`user` or `decider`, `null` when unknown), its cost per million tokens when known, its fit to the work profile's needs computed with the `decider-rules` fit formula, and its own supported efforts restricted to `low`, `medium`, `high` and `xhigh` in rank order (`null` when unknown). The fit SHALL only be sent as a fact: it MUST NOT filter, rank or replace a candidate. The System One state SHALL also carry `tags`, the meaning of every capability tag and operating trait as the session rubric of its version defines it. The System One state sent to an entry for a session request MUST NOT carry the mode's target mix: the target mix is applied only by the cut points and tuning; apart from its risk signals, the effort request is not changed by this requirement. Only risk signal names listed in `decider-rules` › `RISK_SIGNALS` SHALL be sent; any other name in a context MUST be dropped from what is sent and MUST NOT raise the effort. The request SHALL ask five questions: `tier` over the offered tiers and `effort` over the offered efforts, as Score questions under "Session rubric", `model` over the candidates, as a Choice question under "Session rubric", and `risk:irreversible` and `risk:security`, as noul questions under "Risk questions". An effort decision request SHALL carry the risk signals with their meanings the same way and MUST NOT ask a risk question. The offered efforts SHALL be the efforts the model supports, restricted to `low`, `medium`, `high` and `xhigh`; `max` is never offered to a decider and is set only by the fix-loop round-5 policy, which uses `max` only when the model supports it and otherwise its highest supported level. The service MUST NOT narrow or reorder the candidates it was given, and the risk signals and `reviewerIndependence` SHALL only be sent as context: a valid answer naming the implementer's model stays final whatever the setting. An effort decision request SHALL also carry the triggers of its batch, each with its kind and its text cut to 2000 characters, at most the latest 20 of the batch in trigger order; a session decision request MUST carry no trigger. Every trigger id of the batch SHALL still be recorded with the decision, including those not sent. A context whose triggers are malformed SHALL be read by the transport as having none; this affects only what is sent, never which trigger ids are recorded.

#### Scenario: Offered efforts end at xhigh
- **WHEN** a session request is built for a model that supports `low`, `high`, `xhigh` and `max`
- **THEN** the efforts sent to the decider are `low`, `high` and `xhigh`

#### Scenario: Candidates pass through unchanged
- **WHEN** three candidates are given to the service
- **THEN** the request sent to each entry lists the same three candidates in the same order with their tier, scores, score source, cost, fit and efforts

#### Scenario: Candidate facts are sent
- **WHEN** a session request whose needs are `backend` (`core`) and `speed` (`useful`) is sent with a candidate scored `backend` 0.9 and `speed` 0.3 by the user, costing 6 per million tokens and supporting `low`, `high`, `xhigh` and `max`
- **THEN** its candidate state holds score source `user`, cost 6, fit 0.7 and efforts `low`, `high` and `xhigh`

#### Scenario: Unknown facts are sent as null
- **WHEN** a session request is sent with a candidate that has no score source and no efforts
- **THEN** its candidate state holds score source `null` and efforts `null`

#### Scenario: Fit does not reorder the candidates
- **WHEN** a session request is sent with candidate A of fit 0.4 given before candidate B of fit 0.9
- **THEN** the state and the `model` options list A before B

#### Scenario: Tag meanings are sent
- **WHEN** a session request is sent to a System One entry
- **THEN** its state holds `tags` with one meaning for each of the 14 capability tags and 4 operating traits, `data` meaning schemas, migrations and data transformation

#### Scenario: Migration brief reaches the entry with the data scores
- **WHEN** a change main session whose brief summary is a database migration is decided with two `broad` candidates, A scoring `data` 0.3 and B scoring `data` 0.9, and the entry answers `model` with B the most probable
- **THEN** the request state holds the brief, the `data` meaning in `tags` and each candidate's `data` score and fit, and the decision's model is B

#### Scenario: Three questions are asked
- **WHEN** a session request is sent to a System One entry for a project with frontier off
- **THEN** it asks `tier` with levels `basic`, `broad` and `deep`, `model` with one option per candidate, and `effort` with the offered efforts as levels

#### Scenario: Risk questions are asked too
- **WHEN** a session request is sent to a System One entry
- **THEN** it also asks the noul questions `risk:irreversible` and `risk:security`, and no other question

#### Scenario: Signals are sent with their meaning, not their paths
- **WHEN** a session request whose context holds the risk signal `migration`, derived from `db/migrations/002_add.ts`, is sent to a System One entry
- **THEN** the request state's `riskSignals` holds one object with `signal` `migration` and its meaning, and no state field outside `facts.files` holds `db/migrations/002_add.ts`

#### Scenario: Unknown signal name is dropped
- **WHEN** a session request whose context holds the risk signals `touches-auth` and `migration` is sent to a System One entry
- **THEN** the request state's `riskSignals` holds only `migration`

#### Scenario: Effort request carries signals and no risk question
- **WHEN** an effort decision whose context holds the risk signal `migration` is sent to a System One entry
- **THEN** the request state's `riskSignals` holds `migration` with its meaning, and its only question is `effort`

#### Scenario: Independence setting is sent as context
- **WHEN** a reviewer session request is sent to a System One entry with `reviewerIndependence` on, and another with it off
- **THEN** the first request's context holds `reviewerIndependence` `true` and the second `false`, each beside the implementer's model

#### Scenario: Context without the setting reads as off
- **WHEN** a stored request context holds a target mix and risk signals but no `reviewerIndependence`
- **THEN** decoding it gives `reviewerIndependence` `false` with the same target mix and risk signals

#### Scenario: Answer naming the implementer's model stays final
- **WHEN** `reviewerIndependence` is on and a System One entry gives a valid reviewer answer whose highest model probability in the tier is the implementer's model while another candidate of that tier exists
- **THEN** the implementer's model is chosen and the rules are not asked

#### Scenario: Probabilities are read from the answer
- **WHEN** a System One entry answers `tier` and `effort` with level probabilities and `model` with a choice and probabilities
- **THEN** the decision answer holds the tier, model and effort probabilities

#### Scenario: Brief and facts reach the entry
- **WHEN** a session request with a work brief and difficulty `high` is sent to a System One entry
- **THEN** the request state holds the brief as `work` and difficulty `high` in `facts`, next to the role, phase and needs in `workProfile`

#### Scenario: No brief is sent as null
- **WHEN** a session request without a work brief is sent to a System One entry
- **THEN** the request state holds `work` as `null`

#### Scenario: Files are capped
- **WHEN** a session request with work facts holding 80 files is sent to a System One entry
- **THEN** the request state's `facts` hold the first 50 files

#### Scenario: Fix round sent in words
- **WHEN** a session request with work facts holding fix round 2 is sent to a System One entry
- **THEN** the request state's `facts` hold the fix round as words, not as a number

#### Scenario: Target mix is not sent
- **WHEN** a session request is sent to a System One entry in mode `budget`
- **THEN** the request state holds the mode and no target mix

#### Scenario: Effort request carries the batch
- **WHEN** an effort decision is asked for a batch of a `chat` trigger with text "this turned out to be a security fix" and a `ci-failed` trigger with text "unit tests failed on main"
- **THEN** the request sent to the entry carries both triggers with their kinds and texts, in that order

#### Scenario: Trigger text and count are bounded
- **WHEN** a batch holds 25 triggers and one text has 5000 characters
- **THEN** the request carries the latest 20 triggers, no text longer than 2000 characters, and the recorded decision holds all 25 trigger ids

### Requirement: Session rubric
The session questions SHALL be asked under a versioned rubric, version 3 in this change; version 2 added the risk questions, the risk threshold and `riskSignals` to the effort instruction's fields, and version 3 adds the structured `model` instruction, the mode policies and the tag meanings; both keep the version 1 tier and effort levels. The `tier` and `effort` questions SHALL be System One Score questions whose instruction is structured as the question, the state fields to inspect (`work`, `facts`, `workProfile`, and for `effort` also `riskSignals`) and a focus that states the axis (tier: the capability the work needs; effort: the care each step needs) and asks to judge the work in absolute terms, not against any distribution. The `model` question SHALL be a System One Choice question whose instruction is structured as the question, the state fields to inspect (`work`, `facts`, `workProfile`, `candidates`, `tags`), a focus and the policy of the request's project mode. The focus SHALL state that the needs come from `workProfile.needs` and from what `work` implies, read by the tag meanings, and are matched against each candidate's scores; that only the candidates of the tier the work gets are compared, so candidates are ranked within each tier; and that the implementer's model and `reviewerIndependence` are context, not a rule. The policy SHALL be, by mode, the text the scenario "Policy follows the mode" lists. Each `model` option SHALL be keyed by the candidate id and described by its tier, its cost per million tokens (`null` when unknown), its fit and its strongest tags: at most its three highest-scored capability tags with a score above 0, highest first, in capability tag order on a tie.

#### Scenario: Tier and effort are Score questions
- **WHEN** a session request is sent to a System One entry
- **THEN** its `tier` and `effort` questions have type `score` and the structured instruction of rubric version 3, its `model` question has type `choice`, and its `risk:irreversible` and `risk:security` questions have type `noul`

#### Scenario: Version 1 is kept in the fingerprints
- **WHEN** the rubric fingerprint test runs
- **THEN** it pins the fingerprints of versions 1 and 2 unchanged and a new fingerprint for version 3

#### Scenario: Model question is structured
- **WHEN** a session request is sent to a System One entry
- **THEN** its `model` question's instruction holds the question, the fields `work`, `facts`, `workProfile`, `candidates` and `tags` to inspect, the focus and a policy, and the focus names `workProfile.needs`, `work`, `tags`, the comparison within each tier, and `implementerModel` and `reviewerIndependence` as context, not a rule

#### Scenario: Policy follows the mode
- **WHEN** session requests in modes `budget`, `standard` and `premium` are sent to a System One entry
- **THEN** each request's `model` instruction carries exactly its mode's policy from this table:

| Mode | Policy |
|---|---|
| `budget` | the cheapest candidate whose fit covers the work's needs |
| `standard` | the best fit; between close fits, the cheaper |
| `premium` | the best fit, whatever the cost |

#### Scenario: Option describes the candidate
- **WHEN** a session request needing `data` and `frontend` as `core` is sent with a `broad` candidate costing 6 per million tokens, scoring `data` 0.98, `backend` 0.8, `testing` 0.8, `frontend` 0.5 and `speed` 1
- **THEN** its `model` option is described by tier `broad`, cost 6, fit 0.74 and strongest tags `data`, `backend` and `testing`

#### Scenario: Unknown cost
- **WHEN** a session request is sent with a candidate that has no cost
- **THEN** its candidate state holds no cost and its `model` option describes the cost as `null`

### Requirement: Rubric version
Changing a session question's instruction, level, mode policy or tag meaning MUST raise the rubric version. A repository test SHALL pin a fingerprint of the instructions, mode policies, tag meanings and levels of each version and fail when they change without a new version.

#### Scenario: Edit without a version bump fails
- **WHEN** a level is edited and the rubric version is left at 3
- **THEN** the rubric fingerprint test fails

#### Scenario: Edited tag meaning without a version bump fails
- **WHEN** the meaning of `data` is edited and the rubric version is left at 3
- **THEN** the rubric fingerprint test fails

### Requirement: Session rubric levels
The levels of the `tier` question SHALL be the offered tiers and those of `effort` the offered efforts, each in rank order (`basic`, `broad`, `deep`, `frontier`; `low`, `medium`, `high`, `xhigh`). Each level SHALL be an object with the same fields, `what`, `not_for` and `examples`, and its `what` SHALL be the anchor of its rubric version, as the scenario "Rubric version 1 anchors" lists; rubric versions 2 and 3 SHALL keep the version 1 levels unchanged.

#### Scenario: Rubric version 1 anchors
- **WHEN** the levels of rubric version 1 are read
- **THEN** each level's `what` is:

| Level | `what` |
|---|---|
| tier `basic` | follows a clear pattern already in the repository; mechanical edits |
| tier `broad` | an ordinary feature or fix across a few modules, with precedent |
| tier `deep` | new design, coordination across many modules, or non-trivial algorithms or concurrency |
| tier `frontier` | no known solution path, large ambiguity, or correctness very hard to check |
| effort `low` | mechanical change with immediate feedback; mistakes are cheap |
| effort `medium` | routine work, checked by tests |
| effort `high` | mistakes are costly or slow to notice: data, security, public API, wide blast radius |
| effort `xhigh` | irreversible, or the work already failed before |

#### Scenario: Version 2 keeps the levels
- **WHEN** the levels of rubric version 2 or version 3 are read
- **THEN** they equal the levels of rubric version 1

#### Scenario: Levels are anchored and ordered
- **WHEN** a session request offering `basic`, `broad` and `deep` and efforts `low` to `xhigh` is sent to a System One entry
- **THEN** the `tier` levels are `basic`, `broad`, `deep` in that order and the `effort` levels `low` to `xhigh`, each with its `what` from the table, `not_for` and `examples`

#### Scenario: Only offered levels are sent
- **WHEN** a session request offering efforts `low`, `high` and `xhigh` and frontier on is sent
- **THEN** the `effort` levels are `low`, `high`, `xhigh` and the `tier` levels end with `frontier`

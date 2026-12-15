## ADDED Requirements

### Requirement: Session rubric
The session questions SHALL be asked under a versioned rubric, version 1 in this change. The `tier` and `effort` questions SHALL be System One Score questions whose instruction is structured as the question, the state fields to inspect (`work`, `facts`, `workProfile`) and a focus that states the axis (tier: the capability the work needs; effort: the care each step needs) and asks to judge the work in absolute terms, not against any distribution.

#### Scenario: Tier and effort are Score questions
- **WHEN** a session request is sent to a System One entry
- **THEN** its `tier` and `effort` questions have type `score` and the structured instruction of rubric version 1, and its `model` question has type `choice`

### Requirement: Rubric version
Changing a session question's instruction or level MUST raise the rubric version. A repository test SHALL pin a fingerprint of the instructions and levels of each version and fail when they change without a new version.

#### Scenario: Edit without a version bump fails
- **WHEN** a level is edited and the rubric version is left at 1
- **THEN** the rubric fingerprint test fails

### Requirement: Session rubric levels
The levels of the `tier` question SHALL be the offered tiers and those of `effort` the offered efforts, each in rank order (`basic`, `broad`, `deep`, `frontier`; `low`, `medium`, `high`, `xhigh`). Each level SHALL be an object with the same fields, `what`, `not_for` and `examples`, and its `what` SHALL be the anchor of its rubric version, as the scenario "Rubric version 1 anchors" lists.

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

#### Scenario: Levels are anchored and ordered
- **WHEN** a session request offering `basic`, `broad` and `deep` and efforts `low` to `xhigh` is sent to a System One entry
- **THEN** the `tier` levels are `basic`, `broad`, `deep` in that order and the `effort` levels `low` to `xhigh`, each with its `what` from the table, `not_for` and `examples`

#### Scenario: Only offered levels are sent
- **WHEN** a session request offering efforts `low`, `high` and `xhigh` and frontier on is sent
- **THEN** the `effort` levels are `low`, `high`, `xhigh` and the `tier` levels end with `frontier`

### Requirement: Score answers
The answer to a Score question SHALL be read by its probability per level index: each index SHALL map back to the tier or effort sent at that position, giving the tier or effort probabilities of the decision, and the answered tier or effort SHALL be the level with the highest probability, the first on a tie. The answer's own `score` value MUST NOT be used.

#### Scenario: Level indices map back to efforts
- **WHEN** efforts `low`, `high` and `xhigh` were sent and the effort answer has probabilities `"0"` 0.1, `"1"` 0.6 and `"2"` 0.3 and score 1.2
- **THEN** the decision holds effort probabilities `low` 0.1, `high` 0.6 and `xhigh` 0.3 and answered effort `high`

### Requirement: Score answer validity
A Score answer MUST carry probabilities; one whose probabilities do not name exactly the sent level indices, or hold a value outside 0 to 1, MUST be invalid, and the next entry is asked. An absent `tier` answer SHALL still be accepted, as an answer without a tier.

#### Scenario: Missing level index is invalid
- **WHEN** three tier levels were sent and the tier answer names only indices `"0"` and `"1"`
- **THEN** the answer is invalid and the next entry is asked

#### Scenario: Absent tier answer is accepted
- **WHEN** a System One entry answers `model` and `effort` and gives no `tier` answer
- **THEN** the decision answer holds no tier and is decided as an answer without a tier

### Requirement: Single level questions
A tier or effort question with exactly one offered level SHALL NOT be sent: its answer SHALL be that level with probability 1.

#### Scenario: Single offered effort is not asked
- **WHEN** a session request offers the effort `high` only
- **THEN** no `effort` question is sent and the decision answer holds effort `high` with probability 1

## MODIFIED Requirements

### Requirement: Request context
A session decision request SHALL carry the work profile (role, phase and tag needs), the work facts when the caller gives them (difficulty, at most the first 50 files, the fix round in words, persona, risk and priority), the work brief when the caller gives one, as a structured object, the project mode, whether frontier is allowed, risk signals, the attempt number, the models already tried, the model that implemented the work under review, the app setting `reviewerIndependence` (whether the user wants a reviewer or verifier to avoid that model; absent from the caller's context means `false`), the eligible candidates with tier, tag scores and cost, the offered efforts, and the offered tiers. The System One state sent to an entry for a session request MUST NOT carry the mode's target mix: the target mix is applied only by the cut points and tuning; the effort request is not changed by this requirement. The request SHALL ask three questions, each answerable with probabilities over its options: `tier` over the offered tiers and `effort` over the offered efforts, as Score questions under "Session rubric", and `model` over the candidates, as a Choice question. The offered efforts SHALL be the efforts the model supports, restricted to `low`, `medium`, `high` and `xhigh`; `max` is never offered to a decider and is set only by the fix-loop round-5 policy, which uses `max` only when the model supports it and otherwise its highest supported level. The service MUST NOT narrow or reorder the candidates it was given, and the risk signals and `reviewerIndependence` SHALL only be sent as context: a valid answer naming the implementer's model stays final whatever the setting.

#### Scenario: Offered efforts end at xhigh
- **WHEN** a session request is built for a model that supports `low`, `high`, `xhigh` and `max`
- **THEN** the efforts sent to the decider are `low`, `high` and `xhigh`

#### Scenario: Candidates pass through unchanged
- **WHEN** three candidates are given to the service
- **THEN** the request sent to each entry lists the same three candidates in the same order with their tier, scores and cost

#### Scenario: Three questions are asked
- **WHEN** a session request is sent to a System One entry for a project with frontier off
- **THEN** it asks `tier` with levels `basic`, `broad` and `deep`, `model` with one option per candidate, and `effort` with the offered efforts as levels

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

### Requirement: Recorded decisions and events
Each decision SHALL be stored with its change (when it has one), kind (`session`, `effort`, `build-mode` or `scoring`), request id, instant, answering entry or `rules`, failed entries in the order tried, the answer and the reason; for a session or effort decision the project mode of its context; for a session decision the session role of its request, the rubric version it was asked under and the length in characters of its work brief's JSON (0 without one), never the brief; for an effort decision of a milestone the milestone kind (`phase`, `gate` or `answer`); for an effort decision the probabilities, score, cut points, margin and level used; and for a session decision the tier and effort data that `decider-tier-scoring` lists. After the record is stored the service SHALL publish one `decider.decided` event with `decision`, `entry` and `failedEntries`, the requested and used tier when a session decision moved to another tier, and the project id supplied by the caller. A failing bus MUST NOT fail the decision, and a failure to store the record MUST fail it with an error. The store SHALL read, for one mode, the latest session decisions up to a limit and the effort decisions of those sessions, in a fixed number of queries, in time order.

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

#### Scenario: Record without a brief
- **WHEN** a session decision is made for a session without a work brief
- **THEN** its record holds brief length 0

#### Scenario: Record keeps the rubric version and brief length
- **WHEN** a session decision is made under rubric version 1 with a work brief whose JSON is 812 characters
- **THEN** its record holds rubric version 1 and brief length 812, and no record field holds the brief


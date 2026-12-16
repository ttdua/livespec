## MODIFIED Requirements

### Requirement: Valid answer is final
The service SHALL ask each entry once through `DeciderPort`. An entry that times out, fails, is unavailable or answers invalidly MUST be recorded as failed and the next entry asked. The first valid answer MUST be the decision: no rule runs before it to narrow, score or pre-pick, and none runs after it to raise, cap or replace it. For a session decision the tier, the model inside the tier and the effort SHALL be derived from the valid answer as `decider-tier-scoring` defines, and the effort of a session or effort decision SHALL then pass the risk floor of "Risk floor"; both are part of the decider's decision, not rules; the rules thunk given by the caller MUST be called only when every entry failed, none is enabled, or the decided tier has no usable candidate as `decider-tier-scoring` defines, and then once. For a build-mode decision the rules thunk MUST be called only when every entry failed or none is enabled, once, and its result is the decision with entry `rules`. An effort re-decision and a scoring MUST NOT call rules: their failure is defined by their own requirements.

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

### Requirement: Request context
A session decision request SHALL carry the work profile (role, phase and tag needs), the work facts when the caller gives them (difficulty, at most the first 50 files, the fix round in words, persona, risk and priority), the work brief when the caller gives one, as a structured object, the project mode, whether frontier is allowed, the risk signals the caller derived, each sent as its name and its meaning as `decider-rules` › "Risk signals from files" defines (never the paths that matched), the attempt number, the models already tried, the model that implemented the work under review, the app setting `reviewerIndependence` (whether the user wants a reviewer or verifier to avoid that model; absent from the caller's context means `false`), the eligible candidates with tier, tag scores and cost, the offered efforts, and the offered tiers. The System One state sent to an entry for a session request MUST NOT carry the mode's target mix: the target mix is applied only by the cut points and tuning; apart from its risk signals, the effort request is not changed by this requirement. Only risk signal names listed in `decider-rules` › `RISK_SIGNALS` SHALL be sent; any other name in a context MUST be dropped from what is sent and MUST NOT raise the effort. The request SHALL ask five questions: `tier` over the offered tiers and `effort` over the offered efforts, as Score questions under "Session rubric", `model` over the candidates, as a Choice question, and `risk:irreversible` and `risk:security`, as noul questions under "Risk questions". An effort decision request SHALL carry the risk signals with their meanings the same way and MUST NOT ask a risk question. The offered efforts SHALL be the efforts the model supports, restricted to `low`, `medium`, `high` and `xhigh`; `max` is never offered to a decider and is set only by the fix-loop round-5 policy, which uses `max` only when the model supports it and otherwise its highest supported level. The service MUST NOT narrow or reorder the candidates it was given, and the risk signals and `reviewerIndependence` SHALL only be sent as context: a valid answer naming the implementer's model stays final whatever the setting. An effort decision request SHALL also carry the triggers of its batch, each with its kind and its text cut to 2000 characters, at most the latest 20 of the batch in trigger order; a session decision request MUST carry no trigger. Every trigger id of the batch SHALL still be recorded with the decision, including those not sent. A context whose triggers are malformed SHALL be read by the transport as having none; this affects only what is sent, never which trigger ids are recorded.

#### Scenario: Offered efforts end at xhigh
- **WHEN** a session request is built for a model that supports `low`, `high`, `xhigh` and `max`
- **THEN** the efforts sent to the decider are `low`, `high` and `xhigh`

#### Scenario: Candidates pass through unchanged
- **WHEN** three candidates are given to the service
- **THEN** the request sent to each entry lists the same three candidates in the same order with their tier, scores and cost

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

### Requirement: Recorded decisions and events
Each decision SHALL be stored with its change (when it has one), kind (`session`, `effort`, `build-mode` or `scoring`), request id, instant, answering entry or `rules`, failed entries in the order tried, the answer and the reason; for a session or effort decision the project mode of its context; for a session or effort decision, inside its effort data, the risk block of "Risk floor" (the risk signals sent, the risk probabilities answered, the threshold, and the level before the floor and its cause when the floor raised the effort); for a session decision the session role of its request, the rubric version it was asked under and the length in characters of its work brief's JSON (0 without one), never the brief; for an effort decision the kind and id of every trigger of its batch, in trigger order, stored in the same transaction as the record so that a trigger id is recorded once per session; for an effort decision the probabilities, score, cut points, margin and level used; and for a session decision the tier and effort data that `decider-tier-scoring` lists. After the record is stored the service SHALL publish one `decider.decided` event with `decision`, `entry` and `failedEntries`, the requested and used tier when a session decision moved to another tier, and the project id supplied by the caller. A failing bus MUST NOT fail the decision, and a failure to store the record MUST fail it with an error. The store SHALL read, for one mode, the latest session decisions up to a limit and the effort decisions of those sessions with their triggers, in a fixed number of queries, in time order. Effort decisions recorded before this change SHALL keep their milestone as their one trigger.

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
- **THEN** the first record holds mode `budget` and role `implementer`, and the second mode `standard` and one trigger of kind `phase`

#### Scenario: Records keep mode, role and trigger kinds
- **WHEN** an implementer session decision in mode `budget` and an effort decision of a batch of a `phase` trigger and a `chat` trigger in mode `standard` are recorded
- **THEN** the first record holds mode `budget` and role `implementer`, and the second mode `standard` and the triggers `phase` and `chat` with their ids

#### Scenario: Stored milestone becomes a trigger
- **WHEN** the store is migrated with an effort decision of a `gate` milestone `m-1`
- **THEN** that decision reads back with one trigger of kind `gate` and id `m-1`, and a new decision for trigger id `m-1` of the same session returns it without a call

#### Scenario: Decisions of a mode in one query
- **WHEN** the decisions of mode `standard` are read with limit 500 against 10 and against 2000 stored session decisions, each session with 10 effort decisions, with a counting store
- **THEN** both reads use the same number of queries, and the second returns the latest 500 session decisions of `standard` with all their effort decisions and triggers, in time order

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
- **WHEN** a session decision is made under rubric version 2 with a work brief whose JSON is 812 characters
- **THEN** its record holds rubric version 2 and brief length 812, and no record field holds the brief

#### Scenario: Record keeps the risk data
- **WHEN** entry A answers a session request carrying the signal `migration` with effort probabilities mapping to `medium`, `risk:irreversible` 0.4 and `risk:security` 0.1
- **THEN** the record's effort data holds level `high`, and a risk block with signals `["migration"]`, probabilities irreversible 0.4 and security 0.1, threshold 0.7, and floor from `medium` with cause `signal`

#### Scenario: Older records read without risk data
- **WHEN** a decision stored before this change is read
- **THEN** it reads back unchanged, with no risk block

### Requirement: Session rubric
The session questions SHALL be asked under a versioned rubric, version 2 in this change; version 2 adds the risk questions, the risk threshold and `riskSignals` to the effort instruction's fields, and keeps the version 1 tier and effort levels. The `tier` and `effort` questions SHALL be System One Score questions whose instruction is structured as the question, the state fields to inspect (`work`, `facts`, `workProfile`, and for `effort` also `riskSignals`) and a focus that states the axis (tier: the capability the work needs; effort: the care each step needs) and asks to judge the work in absolute terms, not against any distribution.

#### Scenario: Tier and effort are Score questions
- **WHEN** a session request is sent to a System One entry
- **THEN** its `tier` and `effort` questions have type `score` and the structured instruction of rubric version 2, its `model` question has type `choice`, and its `risk:irreversible` and `risk:security` questions have type `noul`

#### Scenario: Version 1 is kept in the fingerprints
- **WHEN** the rubric fingerprint test runs
- **THEN** it pins the fingerprint of version 1 unchanged and a new fingerprint for version 2

### Requirement: Session rubric levels
The levels of the `tier` question SHALL be the offered tiers and those of `effort` the offered efforts, each in rank order (`basic`, `broad`, `deep`, `frontier`; `low`, `medium`, `high`, `xhigh`). Each level SHALL be an object with the same fields, `what`, `not_for` and `examples`, and its `what` SHALL be the anchor of its rubric version, as the scenario "Rubric version 1 anchors" lists; rubric version 2 SHALL keep the version 1 levels unchanged.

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
- **WHEN** the levels of rubric version 2 are read
- **THEN** they equal the levels of rubric version 1

#### Scenario: Levels are anchored and ordered
- **WHEN** a session request offering `basic`, `broad` and `deep` and efforts `low` to `xhigh` is sent to a System One entry
- **THEN** the `tier` levels are `basic`, `broad`, `deep` in that order and the `effort` levels `low` to `xhigh`, each with its `what` from the table, `not_for` and `examples`

#### Scenario: Only offered levels are sent
- **WHEN** a session request offering efforts `low`, `high` and `xhigh` and frontier on is sent
- **THEN** the `effort` levels are `low`, `high`, `xhigh` and the `tier` levels end with `frontier`

## ADDED Requirements

### Requirement: Risk questions
A session request SHALL ask the noul questions `risk:irreversible` and `risk:security` under the session rubric, each with anchored `true` and `false` criteria as "Rubric version 2 risk anchors" lists. Each instruction, a text, SHALL name the state fields to inspect (`work`, `facts`, `riskSignals`) and SHALL state that the decider sees descriptions, signals and path names only, never file contents, answers from what the work says it changes, and answers low when the change is not described.

#### Scenario: Instruction names what the decider can read
- **WHEN** the risk questions of rubric version 2 are read
- **THEN** each instruction names `work`, `facts` and `riskSignals`, and says file contents are never seen and an undescribed change is answered low

#### Scenario: Rubric version 2 risk anchors
- **WHEN** the risk questions of rubric version 2 are read
- **THEN** their criteria are:

| Question | `true` | `false` |
|---|---|---|
| `risk:irreversible` | if a mistake here were merged and released, reverting the code would not undo its effect: stored data or schema changed, a published contract or format others depend on, or history rewritten | a mistake here would be undone by reverting the code |
| `risk:security` | the work changes who can do or see what: authentication, authorization, secrets, input handling at a trust boundary, or the isolation of what an agent may run | the work does not change who can do or see what |

### Requirement: Risk answers
Each risk answer SHALL be read as a probability from 0 to 1 into the decision's `riskProbabilities` (`irreversible`, `security`). A present risk answer that is not a noul or is outside 0 to 1 MUST make the answer invalid, and the next entry is asked; an absent one SHALL be accepted as no probability.

#### Scenario: Risk answers are read
- **WHEN** a System One entry answers `risk:irreversible` with noul 0.8 and `risk:security` with noul 0.1
- **THEN** the decision answer holds `riskProbabilities` irreversible 0.8 and security 0.1

#### Scenario: Absent risk answer is accepted
- **WHEN** a System One entry answers `tier`, `model` and `effort` and no risk question
- **THEN** the answer is valid and holds no risk probability

#### Scenario: Risk answer out of range is invalid
- **WHEN** entry A answers `risk:security` with noul 1.4 and entry B answers validly
- **THEN** A is recorded as failed and the decision is B's

### Requirement: Risk floor
After the cut points (and an effort decision's lowering check), an entry's effort SHALL be raised to at least `high` when the request carried a risk signal or, for a session decision, a risk probability is above the rubric threshold (0.7 in version 2, never stored or tuned). Without `high` offered, it SHALL rise to the lowest offered level above `high`, else the highest offered. It MUST NOT apply to rules decisions or kept efforts.

#### Scenario: Signal floors a low answer
- **WHEN** a session request carries the signal `migration` and the entry's effort maps to `low`
- **THEN** the effort is `high`, recorded with floor from `low` and cause `signal`

#### Scenario: Confident risk answer floors
- **WHEN** a session request carries no signal and the entry's effort maps to `medium` with `risk:irreversible` 0.85
- **THEN** the effort is `high`, recorded with cause `answer`

#### Scenario: Answer at the threshold does not floor
- **WHEN** a session request carries no signal and the entry's effort maps to `medium` with `risk:security` exactly 0.7
- **THEN** the effort is `medium`, with no floor recorded

#### Scenario: Copy fix stays low
- **WHEN** a session request for a copy fix carries no signal and the entry's effort maps to `low` with both risk answers 0.05
- **THEN** the effort is `low`

#### Scenario: Higher level is kept
- **WHEN** a session request carries the signal `migration` and the entry's effort maps to `xhigh`
- **THEN** the effort is `xhigh`, with no floor recorded

#### Scenario: Floor on an effort re-decision
- **WHEN** a session at `high` asks an effort decision carrying the signal `migration` and the answer's score maps to `low` past the lowering margin
- **THEN** the effort stays `high`, recorded with floor from `low` and cause `signal`

#### Scenario: High not offered
- **WHEN** a session request carrying the signal `migration` offers `low`, `medium` and `xhigh` and the effort maps to `low`
- **THEN** the effort is `xhigh`

#### Scenario: Answer floor is not carried to re-decisions
- **WHEN** a session was floored to `high` at creation by `risk:irreversible` 0.85 with no signal, and a milestone re-decision's score maps to `medium` past the lowering margin
- **THEN** the effort becomes `medium`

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
- **WHEN** entry A answers a session request carrying the signal `migration`, its requested tier has no candidate with `allowTierDown` off, and the rules decide
- **THEN** the record holds entry `rules`, `answeredBy` `A`, and no risk block

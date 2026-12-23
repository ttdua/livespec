## MODIFIED Requirements

### Requirement: Request context
A session decision request SHALL carry the work profile (role, phase and tag needs), the work facts when the caller gives them (difficulty, at most the first 50 files, the fix round in words, persona, risk and priority), the work brief when the caller gives one, as a structured object, the project mode, whether frontier is allowed, the risk signals the caller derived, each sent as its name and its meaning as `decider-rules` › "Risk signals from files" defines (never the paths that matched), the attempt number, the models already tried, the model that implemented the work under review, the app setting `reviewerIndependence` (whether the user wants a reviewer or verifier to avoid that model; absent from the caller's context means `false`), the eligible candidates, the offered efforts, and the offered tiers. Each candidate SHALL be sent with its tier, its tag scores, the source of its scores (`user` or `decider`, `null` when unknown), its cost per million tokens when known, its fit to the work profile's needs computed with the `decider-rules` fit formula, and its own supported efforts restricted to `low`, `medium`, `high` and `xhigh` in rank order (`null` when unknown). The fit SHALL only be sent as a fact: it MUST NOT filter, rank or replace a candidate. The System One state SHALL also carry `tags`, the meaning of every capability tag and operating trait as the session rubric of its version defines it. The System One state sent to an entry for a session or effort request MUST NOT carry the mode's target mix: the target mix is applied only by the cut points and tuning. Only risk signal names listed in `decider-rules` › `RISK_SIGNALS` SHALL be sent; any other name in a context MUST be dropped from what is sent and MUST NOT raise the effort. The request SHALL ask five questions: `tier` over the offered tiers and `effort` over the offered efforts, as Score questions under "Session rubric", `model` over the candidates, as a Choice question under "Session rubric", and `risk:irreversible` and `risk:security`, as noul questions under "Risk questions". An effort decision request SHALL carry the risk signals with their meanings the same way. An effort decision request SHALL also carry, when the caller gives them, the session's role and current phase kind, its work brief (the same object its session request carried) and its work facts; the state sent to an entry SHALL hold them as `workProfile` (role and phase kind; the tag needs serve the model choice and are not sent), `work` and `facts`, each `null` when absent. A session request's state SHALL hold `timeline` as an empty timeline and `triggers` as an empty list, so both requests name the same fields. The state of an effort request MUST NOT carry the session's current effort level: the entry judges the work in absolute terms, and the current level is used only by the lowering check of *Effort level from cut points*. The effort request SHALL ask three questions: `effort`, as the Score question of "Session rubric" over the offered efforts, and `risk:irreversible` and `risk:security`, as the same noul questions a session request asks under "Risk questions". The shared `effort` question means that a creation score and a re-decision score share one scale; an entry's effort answer without probabilities is therefore invalid under "Score answer validity", and an effort without a score comes only from a policy decision or a record stored before this change.

An effort decision request SHALL carry a `timeline`: the events of the session since its creation, oldest first, each with its instant and one of these types:
- `decided`: the session's creation decision (marked `creation`, with the tier it used, or the requested tier when it used none, and the effort it chose, from its effort data or else its answer; none when the record holds neither, as when no candidate was usable) and every later effort decision of the session, answered, kept after a failure or made by policy (its resulting level and the kinds of its triggers), all read by the service from its own records, at most the latest 20;
- `attempt`: a unit attempt of the change, with its round and outcome (`green` or `red`), given by the caller;
- `review`: a finished review of the change, with its round and number of findings, given by the caller;
- `input`: an Input the session received, with its class and its text cut to 500 characters, given by the caller.

The timeline SHALL hold at most the latest 20 events, and the creation decision SHALL always be kept as its first event when the session has one, with caller events older than it left out; a `truncated` flag SHALL be set when events were left out, including when the caller marked its own events as cut and when the service's read left out older decisions. A failure to read the service's own records SHALL leave out the `decided` events, log a warning naming the part and the error name, and let the decision proceed; the caller's events are still sent. The offered efforts SHALL be the efforts the model supports, restricted to `low`, `medium`, `high` and `xhigh`; `max` is never offered to a decider and is set only by the fix-loop round-5 policy, which uses `max` only when the model supports it and otherwise its highest supported level. The service MUST NOT narrow or reorder the candidates it was given, and the risk signals and `reviewerIndependence` SHALL only be sent as context: a valid answer naming the implementer's model stays final whatever the setting. An effort decision request SHALL also carry the triggers of its batch, each with its kind and its text cut to 2000 characters, at most the latest 20 of the batch in trigger order; a session decision request MUST carry no trigger. Every trigger id of the batch SHALL still be recorded with the decision, including those not sent. A context whose triggers are malformed SHALL be read by the transport as having none; this affects only what is sent, never which trigger ids are recorded.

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
- **WHEN** an effort decision for a `chat` batch whose context holds the risk signal `migration` is asked for a model whose offerable efforts are `high` only
- **THEN** no request is sent to an entry, so no risk question is asked

#### Scenario: Effort request carries signals and the risk questions
- **WHEN** an effort decision whose context holds the risk signal `migration` is sent to a System One entry
- **THEN** the request state's `riskSignals` holds `migration` with its meaning, and its questions are exactly `effort`, `risk:irreversible` and `risk:security`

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

#### Scenario: Re-decision carries the creation brief
- **WHEN** an effort decision is asked for a main session whose session request carried work brief `B`, with role `main`, phase kind `build` and that brief in the request
- **THEN** the request state sent to the entry holds `B` as `work`, role `main` and phase kind `build` in `workProfile`, and neither a target mix nor the current effort

#### Scenario: Timeline orders decisions and outcomes
- **WHEN** an effort decision is asked for a session created at 09:00 with tier `broad` and effort `medium`, whose caller gives a red attempt of round 1 at 09:20, an instruction at 09:35 and a review with 3 findings at 09:40, and whose earlier recorded `gate` decision raised the level to `high` at 09:41
- **THEN** the request state's `timeline` holds, in this order, the creation decision (`broad`, `medium`), the attempt, the instruction, the review and the `gate` decision at `high`

#### Scenario: Timeline is bounded and keeps the creation decision
- **WHEN** an effort decision is asked for a session with a creation decision, 14 later effort decisions and 12 caller events
- **THEN** the timeline holds the creation decision followed by the latest 19 other events, and is marked `truncated`

#### Scenario: Caller truncation is kept
- **WHEN** the caller gives 5 events marked as cut and the session has only its creation decision
- **THEN** the timeline holds 6 events and is marked `truncated`

#### Scenario: Input text is cut
- **WHEN** the caller gives an `input` event whose text has 3000 characters
- **THEN** the timeline event's text has 500 characters

#### Scenario: Failed record read does not block
- **WHEN** reading the session's records fails while an effort decision is asked with two caller events
- **THEN** the request is sent with a timeline of the two caller events and no `decided` event, a warning is logged, and the decision is recorded

#### Scenario: Effort request without context parts
- **WHEN** an effort decision is asked with no role, brief, facts or caller events for a session with no recorded decision
- **THEN** the request state holds `workProfile`, `work` and `facts` as `null` and an empty timeline, and the `effort` question is still asked

#### Scenario: Effort answer without probabilities is invalid
- **WHEN** a System One entry answers an effort decision request's `effort` with a level and no probabilities
- **THEN** the answer is invalid and the next entry is asked

#### Scenario: Older decisions cut by the read mark the timeline
- **WHEN** an effort decision is asked for a session with its creation decision and 30 earlier effort decisions and no caller event
- **THEN** the timeline holds the creation decision and the latest 19 decisions, and is marked `truncated`

#### Scenario: Effort request asks a Score question
- **WHEN** an effort decision offering `low`, `medium`, `high` and `xhigh` is sent to a System One entry
- **THEN** its `effort` question has type `score`, with the instruction and levels of the current rubric version

#### Scenario: Trigger text and count are bounded
- **WHEN** a batch holds 25 triggers and one text has 5000 characters
- **THEN** the request carries the latest 20 triggers, no text longer than 2000 characters, and the recorded decision holds all 25 trigger ids

### Requirement: Recorded decisions and events
Each decision SHALL be stored with its change (when it has one), kind (`session`, `effort`, `build-mode` or `scoring`), request id, instant, answering entry or `rules`, failed entries in the order tried, the answer and the reason; for a session or effort decision the project mode of its context; for a session or effort decision, inside its effort data, the risk block of "Risk floor" (the risk signals sent, the risk probabilities answered, the threshold, and the level before the floor and its cause when the floor raised the effort); for a session or effort decision the rubric version it was asked under (an effort decision made without a call, by policy or after every entry failed, keeps the current version too); for a session decision the session role of its request and the length in characters of its work brief's JSON (0 without one), never the brief; for an effort decision the kind and id of every trigger of its batch, in trigger order, stored in the same transaction as the record so that a trigger id is recorded once per session; for an effort decision the probabilities, score, cut points, margin and level used; and for a session decision the tier and effort data that `decider-tier-scoring` lists. After the record is stored the service SHALL publish one `decider.decided` event with `decision`, `entry` and `failedEntries`, the requested and used tier when a session decision moved to another tier, and the project id supplied by the caller. A failing bus MUST NOT fail the decision, and a failure to store the record MUST fail it with an error. The store SHALL read the records of one session: its session decision and its latest `limit` effort decisions with their triggers, in time order, with whether more were left out, in a fixed number of queries. The store SHALL read, for one mode, the latest session decisions up to a limit and the effort decisions of those sessions with their triggers, in a fixed number of queries, in time order. Effort decisions recorded before this change SHALL keep their milestone as their one trigger.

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
- **WHEN** a session decision is made under rubric version 5 with a work brief whose JSON is 812 characters
- **THEN** its record holds rubric version 5 and brief length 812, and no record field holds the brief

#### Scenario: Effort record keeps the rubric version
- **WHEN** an effort decision of a `chat` batch is answered under rubric version 5, and another batch is kept after every entry failed
- **THEN** both effort records hold rubric version 5, and neither holds the brief or the timeline

#### Scenario: Records of a session in fixed queries
- **WHEN** the records of a session are read with limit 20 against 3 and against 300 stored effort decisions of that session, with a counting store
- **THEN** both reads use the same number of queries, and the second returns the session decision and the latest 20 effort decisions in time order, marked as cut

#### Scenario: Record keeps the risk data
- **WHEN** entry A answers a session request carrying the signal `migration` with effort probabilities mapping to `medium`, `risk:irreversible` 0.4 and `risk:security` 0.1
- **THEN** the record's effort data holds level `high`, and a risk block with signals `["migration"]`, probabilities irreversible 0.4 and security 0.1, threshold 0.7, and floor from `medium` with cause `signal`

#### Scenario: Older records read without risk data
- **WHEN** a decision stored before this change is read
- **THEN** it reads back unchanged, with no risk block

### Requirement: Session rubric
The session questions and the effort question of an effort decision request SHALL be asked under one versioned rubric, version 5 since this change; the same `effort` question SHALL be sent at session creation and at a re-decision, so their scores share one scale. Version 2 added the risk questions, the risk threshold and `riskSignals` to the effort instruction's fields; version 3 added the structured `model` instruction, the mode policies and the tag meanings; version 4 added `timeline` and `triggers` to the effort instruction's fields and a sentence to the effort focus; version 5 adds `timeline` and `triggers` to the fields of the risk questions and rewrites their limits as "Risk questions" states, and keeps the effort instruction, the tier instruction, the `model` instruction, the mode policies, the tag meanings, the anchors of the risk questions, the risk threshold of 0.7 and the version 1 tier and effort levels. The `tier` and `effort` questions SHALL be System One Score questions whose instruction is structured as the question, the state fields to inspect (`work`, `facts`, `workProfile`, and for `effort` also `riskSignals`, `timeline` and `triggers`) and a focus that states the axis (tier: the capability the work needs; effort: the care each step needs) and asks to judge the work in absolute terms, not against any distribution. The effort focus SHALL also say to judge the care the remaining work needs, to let failures and findings in the timeline raise it, and to lower it only when the timeline shows the work is simpler than judged. The `model` question SHALL be a System One Choice question whose instruction is structured as the question, the state fields to inspect (`work`, `facts`, `workProfile`, `candidates`, `tags`), a focus and the policy of the request's project mode. The focus SHALL state that the needs come from `workProfile.needs` and from what `work` implies, read by the tag meanings, and are matched against each candidate's scores; that only the candidates of the tier the work gets are compared, so candidates are ranked within each tier; and that the implementer's model and `reviewerIndependence` are context, not a rule. The policy SHALL be, by mode, the text the scenario "Policy follows the mode" lists. Each `model` option SHALL be keyed by the candidate id and described by its tier, its cost per million tokens (`null` when unknown), its fit and its strongest tags: at most its three highest-scored capability tags with a score above 0, highest first, in capability tag order on a tie.

#### Scenario: Tier and effort are Score questions
- **WHEN** a session request is sent to a System One entry
- **THEN** its `tier` and `effort` questions have type `score` and the structured instruction of rubric version 5, its `model` question has type `choice`, and its `risk:irreversible` and `risk:security` questions have type `noul`

#### Scenario: Version 1 is kept in the fingerprints
- **WHEN** the rubric fingerprint test runs
- **THEN** it pins the fingerprints of versions 1, 2, 3 and 4 unchanged and a new fingerprint for version 5

#### Scenario: Creation and re-decision share the effort question
- **WHEN** a session request and an effort decision request, both offering `low` to `xhigh`, are sent to a System One entry
- **THEN** both `effort` questions have the same instruction and the same levels, and both states hold `timeline` and `triggers`, empty for the session request

#### Scenario: Effort instruction names the timeline
- **WHEN** the rubric version 5 `effort` instruction is read
- **THEN** it inspects `work`, `facts`, `workProfile`, `riskSignals`, `timeline` and `triggers`, its focus mentions the timeline, and the `tier` instruction inspects `work`, `facts` and `workProfile`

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
Changing a session question's instruction, level, mode policy or tag meaning MUST raise the rubric version. A repository test SHALL pin a fingerprint of the instructions, mode policies, tag meanings and levels of each version and fail when they change without a new version; the fingerprint of every earlier version SHALL stay pinned.

#### Scenario: Edit without a version bump fails
- **WHEN** a level is edited and the rubric version is left at 5
- **THEN** the rubric fingerprint test fails

#### Scenario: Edited tag meaning without a version bump fails
- **WHEN** the meaning of `data` is edited and the rubric version is left at 5
- **THEN** the rubric fingerprint test fails

### Requirement: Session rubric levels
The levels of the `tier` question SHALL be the offered tiers and those of `effort` the offered efforts, each in rank order (`basic`, `broad`, `deep`, `frontier`; `low`, `medium`, `high`, `xhigh`). Each level SHALL be an object with the same fields, `what`, `not_for` and `examples`, and its `what` SHALL be the anchor of its rubric version, as the scenario "Rubric version 1 anchors" lists; rubric versions 2, 3, 4 and 5 SHALL keep the version 1 levels unchanged, for a session request and for an effort decision request alike.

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

#### Scenario: Version 4 keeps the levels
- **WHEN** the levels of rubric version 4 are read
- **THEN** they equal the levels of rubric version 1

#### Scenario: Levels are anchored and ordered
- **WHEN** a session request offering `basic`, `broad` and `deep` and efforts `low` to `xhigh` is sent to a System One entry
- **THEN** the `tier` levels are `basic`, `broad`, `deep` in that order and the `effort` levels `low` to `xhigh`, each with its `what` from the table, `not_for` and `examples`

#### Scenario: Only offered levels are sent
- **WHEN** a session request offering efforts `low`, `high` and `xhigh` and frontier on is sent
- **THEN** the `effort` levels are `low`, `high`, `xhigh` and the `tier` levels end with `frontier`

#### Scenario: Version 5 keeps the levels
- **WHEN** the levels of rubric version 5 are read
- **THEN** they equal the levels of rubric version 1

### Requirement: Risk questions
A session request and an effort decision request SHALL ask the noul questions `risk:irreversible` and `risk:security` under the session rubric, with the same instructions and criteria in both, and each with the anchored `true` and `false` criteria that "Rubric version 2 risk anchors" lists; version 5 keeps those anchors. Each instruction, a text, SHALL:
- name the state fields to inspect: `work`, `facts`, `riskSignals`, `timeline` and `triggers`;
- state that the decider sees descriptions, signals and path names only, never file contents;
- ask for an answer from what those fields say the work changes, and a low answer when no change is described;
- ask to judge the whole work, done or remaining, and to leave out a part that a later event or trigger says was dropped and will not ship.

#### Scenario: Instruction names what the decider can read
- **WHEN** the risk questions of rubric version 5 are read
- **THEN** each instruction names `work`, `facts`, `riskSignals`, `timeline` and `triggers`, and says file contents are never seen and an undescribed change is answered low

#### Scenario: Rubric version 2 risk anchors
- **WHEN** the risk questions of rubric version 2 are read
- **THEN** their criteria are:

| Question | `true` | `false` |
|---|---|---|
| `risk:irreversible` | if a mistake here were merged and released, reverting the code would not undo its effect: stored data or schema changed, a published contract or format others depend on, or history rewritten | a mistake here would be undone by reverting the code |
| `risk:security` | the work changes who can do or see what: authentication, authorization, secrets, input handling at a trust boundary, or the isolation of what an agent may run | the work does not change who can do or see what |

#### Scenario: Instruction covers the whole work
- **WHEN** the risk questions of rubric version 5 are read
- **THEN** each instruction says to judge the whole work, done or remaining, and to leave out a part that was later dropped and will not ship

#### Scenario: Version 5 keeps the risk anchors
- **WHEN** the criteria of the risk questions of rubric version 5 are read
- **THEN** they equal the criteria "Rubric version 2 risk anchors" lists

#### Scenario: Creation and re-decision share the risk questions
- **WHEN** a session request and an effort decision request are sent to a System One entry
- **THEN** both ask `risk:irreversible` and `risk:security` with the same instructions and criteria

### Requirement: Risk answers
Each risk answer of a session or effort decision SHALL be read as a probability from 0 to 1 into the decision's `riskProbabilities` (`irreversible`, `security`). A present risk answer that is not a noul or is outside 0 to 1 MUST make the answer invalid, and the next entry is asked; an absent one SHALL be accepted as no probability.

#### Scenario: Risk answers are read
- **WHEN** a System One entry answers `risk:irreversible` with noul 0.8 and `risk:security` with noul 0.1
- **THEN** the decision answer holds `riskProbabilities` irreversible 0.8 and security 0.1

#### Scenario: Absent risk answer is accepted
- **WHEN** a System One entry answers `tier`, `model` and `effort` and no risk question
- **THEN** the answer is valid and holds no risk probability

#### Scenario: Risk answer out of range is invalid
- **WHEN** entry A answers `risk:security` with noul 1.4 and entry B answers validly
- **THEN** A is recorded as failed and the decision is B's

#### Scenario: Risk answers of an effort decision are read
- **WHEN** a System One entry answers an effort decision request with `risk:irreversible` noul 0.2 and `risk:security` noul 0.9
- **THEN** the decision answer holds `riskProbabilities` irreversible 0.2 and security 0.9

#### Scenario: Effort answer without risk answers is accepted
- **WHEN** entry A answers an effort decision request's `effort` and no risk question
- **THEN** the decision is A's, and its risk block holds no probability

#### Scenario: Invalid risk answer of an effort decision asks the next entry
- **WHEN** entry A answers an effort decision request with `risk:security` noul 1.4 and entry B answers validly
- **THEN** A is recorded as failed and the decision is B's

### Requirement: Risk floor
After the cut points (and an effort decision's lowering check), an entry's effort SHALL be raised to at least `high` when the request carried a risk signal or a risk probability of the same answer is above the rubric threshold (0.7 since version 2, never stored as a parameter or tuned). Without `high` offered, it SHALL rise to the lowest offered level above `high`, else the highest offered. It MUST NOT apply to rules decisions or kept efforts. A floor set by the risk answers of an earlier decision, at creation or at a re-decision, MUST NOT be carried to a later one: each decision is floored only by its own signals and answers.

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
- **WHEN** a session was floored to `high` at creation by `risk:irreversible` 0.85 with no signal, and a milestone re-decision without a signal is answered with both risk answers 0.05 and a score that maps to `medium` past the lowering margin
- **THEN** the effort becomes `medium`

#### Scenario: Risk answer floors an effort re-decision
- **WHEN** a session at `medium` with no derived signal asks an effort decision for a `chat` trigger saying "this turned out to touch authentication", and the entry's score maps to `medium` with `risk:security` 0.9
- **THEN** the effort becomes `high`, recorded with floor from `medium` and cause `answer`

#### Scenario: Low risk answers let a re-decision lower the effort
- **WHEN** a session at `high` with no derived signal asks an effort decision in mode `standard` with the seed parameters, answered with score 0.85 and both risk answers 0.05
- **THEN** the effort becomes `medium`, with no floor recorded

#### Scenario: Threshold holds on an effort re-decision
- **WHEN** an effort decision of a session at `medium` with no signal maps to `medium` with `risk:security` exactly 0.7
- **THEN** the effort is `medium`, with no floor recorded

#### Scenario: Floor of an earlier re-decision is not carried
- **WHEN** a re-decision was floored to `high` by `risk:security` 0.9 with no signal, and the next one is answered with both risk answers 0.05 and a score that maps to `medium` past the lowering margin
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

#### Scenario: Effort decision records its risk answers
- **WHEN** an effort decision of a session at `medium` with no signal is answered with a score that maps to `medium`, `risk:irreversible` 0.2 and `risk:security` 0.9
- **THEN** its risk block holds no signal, both probabilities, threshold 0.7 and floor from `medium` with cause `answer`

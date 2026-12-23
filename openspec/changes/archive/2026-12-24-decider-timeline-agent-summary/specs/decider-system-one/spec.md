## MODIFIED Requirements

### Requirement: Request context
A session decision request SHALL carry the work profile (role, phase and tag needs), the work facts when the caller gives them (difficulty, at most the first 50 files, the fix round in words, persona, risk and priority), the work brief when the caller gives one, as a structured object, the project mode, whether frontier is allowed, the risk signals the caller derived, each sent as its name and its meaning as `decider-rules` › "Risk signals from files" defines (never the paths that matched), the attempt number, the models already tried, the model that implemented the work under review, the app setting `reviewerIndependence` (whether the user wants a reviewer or verifier to avoid that model; absent from the caller's context means `false`), the eligible candidates, the offered efforts, and the offered tiers. Each candidate SHALL be sent with its tier, its tag scores, the source of its scores (`user` or `decider`, `null` when unknown), its cost per million tokens when known, its fit to the work profile's needs computed with the `decider-rules` fit formula, and its own supported efforts restricted to `low`, `medium`, `high` and `xhigh` in rank order (`null` when unknown). The fit SHALL only be sent as a fact: it MUST NOT filter, rank or replace a candidate. The System One state SHALL also carry `tags`, the meaning of every capability tag and operating trait as the session rubric of its version defines it. The System One state sent to an entry for a session or effort request MUST NOT carry the mode's target mix: the target mix is applied only by the cut points and tuning. Only risk signal names listed in `decider-rules` › `RISK_SIGNALS` SHALL be sent; any other name in a context MUST be dropped from what is sent and MUST NOT raise the effort. The request SHALL ask five questions: `tier` over the offered tiers and `effort` over the offered efforts, as Score questions under "Session rubric", `model` over the candidates, as a Choice question under "Session rubric", and `risk:irreversible` and `risk:security`, as noul questions under "Risk questions". An effort decision request SHALL carry the risk signals with their meanings the same way. An effort decision request SHALL also carry, when the caller gives them, the session's role and current phase kind, its work brief (the same object its session request carried) and its work facts; the state sent to an entry SHALL hold them as `workProfile` (role and phase kind; the tag needs serve the model choice and are not sent), `work` and `facts`, each `null` when absent. A session request's state SHALL hold `timeline` as an empty timeline and `triggers` as an empty list, so both requests name the same fields. The state of an effort request MUST NOT carry the session's current effort level: the entry judges the work in absolute terms, and the current level is used only by the lowering check of *Effort level from cut points*. The effort request SHALL ask three questions: `effort`, as the Score question of "Session rubric" over the offered efforts, and `risk:irreversible` and `risk:security`, as the same noul questions a session request asks under "Risk questions". The shared `effort` question means that a creation score and a re-decision score share one scale; an entry's effort answer without probabilities is therefore invalid under "Score answer validity", and an effort without a score comes only from a policy decision or a record stored before this change.

An effort decision request SHALL carry a `timeline`: the events of the session since its creation, oldest first, each with its instant and one of these types:
- `decided`: the session's creation decision (marked `creation`, with the tier it used, or the requested tier when it used none, and the effort it chose, from its effort data or else its answer; none when the record holds neither, as when no candidate was usable) and every later effort decision of the session, answered, kept after a failure or made by policy (its resulting level and the kinds of its triggers), all read by the service from its own records, at most the latest 20;
- `attempt`: a unit attempt of the change, with its round and outcome (`green` or `red`), given by the caller;
- `review`: a finished review of the change, with its round and number of findings, given by the caller;
- `input`: an Input the session received, with its class and its text cut to 500 characters, given by the caller;
- `turn`: a turn of the session's agent, with its state (`running`, `completed`, `interrupted` or `failed`), the number of its tool calls that finished and the number of those that failed, given by the caller, which bounds how many turns it gives.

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

#### Scenario: Turn events reach the entry
- **WHEN** an effort decision is asked for a session created at 09:00 whose caller gives a red attempt at 09:20 and a `turn` at 09:31 with state `completed`, 14 finished tool calls and 9 failed
- **THEN** the request state's `timeline` holds the creation decision, the attempt and then the `turn` with that state and both counts

#### Scenario: Turns share the bound of the timeline
- **WHEN** an effort decision is asked for a session with a creation decision, whose caller gives 18 attempts followed by 5 `turn` events
- **THEN** the timeline holds the creation decision, the latest 14 attempts and the 5 turns, and is marked `truncated`

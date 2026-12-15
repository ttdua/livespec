## MODIFIED Requirements

### Requirement: Request context
A session decision request SHALL carry the work profile (role, phase and tag needs), the work facts when the caller gives them (difficulty, at most the first 50 files, the fix round in words, persona, risk and priority), the work brief when the caller gives one, as a structured object, the project mode, whether frontier is allowed, risk signals, the attempt number, the models already tried, the model that implemented the work under review, the app setting `reviewerIndependence` (whether the user wants a reviewer or verifier to avoid that model; absent from the caller's context means `false`), the eligible candidates with tier, tag scores and cost, the offered efforts, and the offered tiers. The System One state sent to an entry for a session request MUST NOT carry the mode's target mix: the target mix is applied only by the cut points and tuning; the effort request is not changed by this requirement. The request SHALL ask three questions, each answerable with probabilities over its options: `tier` over the offered tiers and `effort` over the offered efforts, as Score questions under "Session rubric", and `model` over the candidates, as a Choice question. The offered efforts SHALL be the efforts the model supports, restricted to `low`, `medium`, `high` and `xhigh`; `max` is never offered to a decider and is set only by the fix-loop round-5 policy, which uses `max` only when the model supports it and otherwise its highest supported level. The service MUST NOT narrow or reorder the candidates it was given, and the risk signals and `reviewerIndependence` SHALL only be sent as context: a valid answer naming the implementer's model stays final whatever the setting. An effort decision request SHALL also carry the triggers of its batch, each with its kind and its text cut to 2000 characters, at most the latest 20 of the batch in trigger order; a session decision request MUST carry no trigger. Every trigger id of the batch SHALL still be recorded with the decision, including those not sent. A context whose triggers are malformed SHALL be read by the transport as having none; this affects only what is sent, never which trigger ids are recorded.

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

#### Scenario: Effort request carries the batch
- **WHEN** an effort decision is asked for a batch of a `chat` trigger with text "this turned out to be a security fix" and a `ci-failed` trigger with text "unit tests failed on main"
- **THEN** the request sent to the entry carries both triggers with their kinds and texts, in that order

#### Scenario: Trigger text and count are bounded
- **WHEN** a batch holds 25 triggers and one text has 5000 characters
- **THEN** the request carries the latest 20 triggers, no text longer than 2000 characters, and the recorded decision holds all 25 trigger ids

### Requirement: Effort re-decision policy
The service SHALL ask the list for an effort during a session only when the session is a change main session or a Shaping session, its model is not flagged (the trait `effort-change-breaks-cache` is not true), and the request carries a batch of at least one effort trigger. The effort triggers SHALL be exactly these kinds, fixed in this specification and not changed at runtime or by tuning:
- the milestones: `phase` (a phase transition), `gate` (a gate decision) and `answer` (the answer to a stuck report or a scope decision);
- `chat` (a user chat message), `instruction` (an orchestrator instruction), `ci-failed` (a CI-failure signal) and `review-comment` (a review-comment signal).

A CI success, a dependency merged, a `notice` and any Input without a trigger MUST NOT cause a call; subagent sessions and flagged models MUST NOT cause a call either. Each trigger carries an id unique within its session. A batch is the set of triggers decided together; the caller (`session-pool`) forms one batch per step of the session, as its *Effort changes at milestones* defines. The policy SHALL make one call per batch and decide each trigger id once: a batch whose trigger ids were all decided returns the latest recorded decision of those ids without a call, and the ids already decided are dropped from a batch before it is asked. Fix-loop round 5 (a fixed rule that applies to the implementer sessions of the fix loop, whatever their kind or model flag, and is checked before the other rules) MUST give `max` (or the model's highest supported level) with no call, recorded and published as a decision with entry `rules`; the triggers of its request, if any, are recorded with it and count as decided. When the resulting level equals the current level the decision MUST be marked as a no-op. A decision of any trigger MAY lower the level, under the cut points and `lowerMargin` of *Effort level from cut points*. On failure of every entry, or on a timeout, the current level SHALL be kept, the rules MUST NOT run, and the triggers of the batch MUST NOT be retried. No effort level stated in a trigger's text SHALL bypass the list.

#### Scenario: Milestone of a main session
- **WHEN** a phase transition of a change main session on an unflagged model is decided
- **THEN** one effort request is sent to the list

#### Scenario: Chat message asks
- **WHEN** the batch of a main session on an unflagged model holds one `chat` trigger
- **THEN** one effort request is sent to the list

#### Scenario: Chat message never asks
- **WHEN** the input is a user chat message enqueued without a trigger, so the batch is empty
- **THEN** no entry is called and the policy returns `keep`

#### Scenario: Input without a trigger never asks
- **WHEN** the batch is empty because the input is a CI success or a `notice`
- **THEN** no entry is called and the policy returns `keep`

#### Scenario: Flagged model keeps its level
- **WHEN** the model is flagged `effort-change-breaks-cache` and the input is not at fix round 5
- **THEN** no entry is called and the policy returns `keep`

#### Scenario: Subagent keeps its level
- **WHEN** the session is a subagent and the input is not at fix round 5
- **THEN** no entry is called and the policy returns `keep`

#### Scenario: One call for a batch
- **WHEN** a batch holds a `chat`, a `review-comment` and a `ci-failed` trigger
- **THEN** one effort request is sent and one decision is recorded with the three trigger ids

#### Scenario: Dedupe on the milestone id
- **WHEN** the same milestone id is decided twice
- **THEN** the second result is the recorded decision and no entry is called

#### Scenario: Dedupe on the trigger id
- **WHEN** the same `chat` trigger id is decided twice
- **THEN** the second result is the recorded decision and no entry is called

#### Scenario: Decided ids leave the batch
- **WHEN** a batch holds trigger `t-1`, already decided, and trigger `t-2`
- **THEN** one effort request is sent and the new decision records only `t-2`

#### Scenario: Trigger decision lowers the level
- **WHEN** the current level is `high`, a `chat` batch is answered with score 0.85 and `lowerMargin` 0.1 in mode `standard`
- **THEN** the level becomes `medium`

#### Scenario: Effort named in a message is not an override
- **WHEN** a `chat` trigger's text is "use xhigh" and the entry answers `medium`
- **THEN** the level is `medium`

#### Scenario: Same level is a no-op
- **WHEN** the resulting level equals the current level
- **THEN** the decision is recorded as a no-op

#### Scenario: Fix round five is max
- **WHEN** the policy is asked at fix round 5 for a model that supports `max`
- **THEN** it returns `max`, no entry is called, and a decision with entry `rules` is recorded

#### Scenario: Fix round five decides its triggers
- **WHEN** the policy is asked at fix round 5 with a batch holding trigger `t-5`, and later asked again for `t-5`
- **THEN** the first decision records `t-5`, and the second returns it without a call

#### Scenario: Fix round five on a model without max
- **WHEN** the model's highest supported level is `xhigh`
- **THEN** the policy returns `xhigh`

#### Scenario: Failure keeps the level
- **WHEN** every entry times out for a batch
- **THEN** the current level is kept, the rules thunk is never called, one decision with entry `rules` and the failed entries is recorded and published, and a repeated request for any trigger id of that batch gives the same result without a call

### Requirement: Recorded decisions and events
Each decision SHALL be stored with its change (when it has one), kind (`session`, `effort`, `build-mode` or `scoring`), request id, instant, answering entry or `rules`, failed entries in the order tried, the answer and the reason; for a session or effort decision the project mode of its context; for a session decision the session role of its request, the rubric version it was asked under and the length in characters of its work brief's JSON (0 without one), never the brief; for an effort decision the kind and id of every trigger of its batch, in trigger order, stored in the same transaction as the record so that a trigger id is recorded once per session; for an effort decision the probabilities, score, cut points, margin and level used; and for a session decision the tier and effort data that `decider-tier-scoring` lists. After the record is stored the service SHALL publish one `decider.decided` event with `decision`, `entry` and `failedEntries`, the requested and used tier when a session decision moved to another tier, and the project id supplied by the caller. A failing bus MUST NOT fail the decision, and a failure to store the record MUST fail it with an error. The store SHALL read, for one mode, the latest session decisions up to a limit and the effort decisions of those sessions with their triggers, in a fixed number of queries, in time order. Effort decisions recorded before this change SHALL keep their milestone as their one trigger.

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
- **WHEN** a session decision is made under rubric version 1 with a work brief whose JSON is 812 characters
- **THEN** its record holds rubric version 1 and brief length 812, and no record field holds the brief

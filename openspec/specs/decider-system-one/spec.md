# decider-system-one Specification

## Purpose

Defines `@livespec/decider-system-one`, the global decider list of the workbench, placed in front of the `decider-rules` fallback:
- entries (URL, model, API key variable name, timeout, enabled, position), the strategy `ordered`, `round-robin` or `random`, and rules as the built-in last entry;
- the System One transport and the validation of every answer against the offered candidates and efforts, with a valid answer final;
- the request context and the effort score: Jev's probabilities turned into a level by stored, seeded cut points and a lowering margin, with no threshold in the logic;
- the effort re-decision policy for long sessions, build-mode and model scoring decisions;
- recorded decisions, the `decider.decided` event, traced decisions and the two reads for the UI.

## Requirements


### Requirement: Decider list package
The workspace SHALL provide `@livespec/decider-system-one` with a `domain` that imports only `@livespec/contracts`, `@livespec/decider` and relative modules and calls no `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.`, a `server` entry (the list service, the System One client and a SQLite store under the migration set `deciders`), and a `fakes` entry with an in-memory store and a scripted transport. The in-memory and SQLite stores MUST pass the same store contract tests. A repository guard test SHALL enforce the purity rule on the `domain` code with comments stripped.

#### Scenario: Stores behave alike
- **WHEN** the store contract suite runs against the in-memory store and against the SQLite store on a test store
- **THEN** both pass every test of the suite

#### Scenario: Domain stays pure
- **WHEN** the guard scans `packages/decider-system-one/src/domain`
- **THEN** it reports no other import than `@livespec/contracts`, `@livespec/decider` and relative paths, and no impure call

#### Scenario: Guard catches an impure call
- **WHEN** the guard checks a domain file that contains `Math.random()`
- **THEN** it reports that file

### Requirement: Decider entries and strategy
The list SHALL hold entries with a unique id, a URL, a model, the name of the environment variable that holds the API key, a timeout in milliseconds, an enabled flag and a position, and one strategy `ordered`, `round-robin` or `random`. An entry MUST be refused with `invalid-entry` and issues naming each bad field when its URL is not HTTPS or loopback (`localhost`, `127.0.0.0/8` or `[::1]`, checked on the parsed host), has a user name or password, when the key variable name is not a valid environment variable name, or when the model is empty or the timeout is not a positive integer. The key value MUST NOT be stored. The service SHALL add, edit, remove, enable or disable and reorder entries and set the strategy, serially, and an entry id MUST be unique (`entry-exists` otherwise). Rules SHALL always be the last fallback, built in, and MUST NOT be removable or listed as an editable entry.

#### Scenario: Valid entry is added
- **WHEN** an entry with URL `https://api.typesafe.ai/v1/systemone`, model `jev-latest`, key variable `TYPESAFE_API_KEY` and timeout 1500 is added
- **THEN** the list holds it at the next position, enabled

#### Scenario: Plain HTTP to a remote host is refused
- **WHEN** an entry with URL `http://decider.example.com/v1` is added
- **THEN** the result is `invalid-entry` with an issue on the URL field

#### Scenario: Loopback HTTP is accepted
- **WHEN** an entry with URL `http://127.0.0.1:8080/v1` is added
- **THEN** the entry is stored

#### Scenario: URL with credentials is refused
- **WHEN** an entry with URL `https://user:secret@api.example.com/v1` is added
- **THEN** the result is `invalid-entry` with an issue on the URL field

#### Scenario: Bad key variable name is refused
- **WHEN** an entry with key variable `my key` is added
- **THEN** the result is `invalid-entry` with an issue on the key variable field

#### Scenario: Empty model and bad timeout are refused
- **WHEN** an entry with an empty model and timeout 0 is added
- **THEN** the result is `invalid-entry` with an issue on the model field and one on the timeout field

#### Scenario: Duplicate id is refused
- **WHEN** an entry whose id already exists is added
- **THEN** the result is `entry-exists` and the list is unchanged

#### Scenario: Edit, disable, reorder and remove
- **WHEN** an entry is edited, disabled, moved to the first position and then removed
- **THEN** each change is stored and listed in position order, and the removed entry is no longer listed

#### Scenario: Strategy is set
- **WHEN** the strategy is set to `random`
- **THEN** the list reports strategy `random`

#### Scenario: Rules cannot be removed
- **WHEN** the entries are listed and a removal of `rules` is attempted
- **THEN** `rules` is not listed and the removal is refused with `not-found`

### Requirement: Start order by strategy
For each request the service SHALL order the enabled entries by their position and start at the entry the strategy gives: `ordered` always at the first; `round-robin` at the entry after the one that started the previous request (kept in memory and starting at the first entry after a restart), wrapping around; `random` at the enabled entry whose index an injected random source returns. The entries before the start MUST be asked after the others, in position order, so every enabled entry is tried once at most. Disabled entries SHALL be skipped and MUST NOT appear in `failedEntries`.

#### Scenario: Ordered always starts first
- **WHEN** three enabled entries A, B and C are asked for three requests with strategy `ordered`
- **THEN** each request asks A first

#### Scenario: Round-robin rotates the start
- **WHEN** three requests are made with strategy `round-robin` and every entry answers
- **THEN** the answering entries are A, B and C in that order, and a fourth request starts at A again

#### Scenario: Random uses the injected source
- **WHEN** the random source returns 1, then 2 for entries A, B and C with strategy `random`
- **THEN** the first request starts at B and the second at C

#### Scenario: Wrap around after the start
- **WHEN** a request starts at B and B fails
- **THEN** C is asked next, then A, then the rules

#### Scenario: Disabled entry is skipped
- **WHEN** B is disabled and A fails
- **THEN** C is asked next and `failedEntries` lists only A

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

### Requirement: System One transport
The System One client SHALL send one POST per entry per decision, with the entry's model and the request, a bearer token read at call time from the entry's key variable through an injected environment reader, and no retry. It MUST NOT follow redirects, MUST abort at the entry's timeout including a stalled body, and MUST cap the response body at 262144 bytes. A missing or empty key MUST make the entry fail as `unavailable` without sending a request. A status outside 200 to 299, a redirect, an oversized body or a failed connection SHALL map to `unavailable`, a timeout to `timeout`, and a body that is not valid JSON or has no `answers` to `invalid-answer`. An error, span or log MUST NOT contain the key, a request header or the response body.

#### Scenario: Request carries the bearer token
- **WHEN** the client asks an entry whose key variable `TYPESAFE_API_KEY` holds `k1`
- **THEN** one POST is sent with the header `Authorization: Bearer k1` and the entry's model

#### Scenario: Missing key
- **WHEN** the key variable is unset
- **THEN** no request is sent and the result is `unavailable`

#### Scenario: Redirect is not followed
- **WHEN** the server answers `302`
- **THEN** the result is `unavailable` and no second request is made

#### Scenario: Stalled body times out
- **WHEN** the server sends headers and then stalls past the timeout
- **THEN** the result is `timeout`

#### Scenario: Oversized body
- **WHEN** the response body exceeds 262144 bytes
- **THEN** the result is `unavailable`

#### Scenario: Non-JSON body
- **WHEN** the response body is not valid JSON
- **THEN** the result is `invalid-answer`

#### Scenario: Secrets never leak
- **WHEN** a request fails with key `k1`, a header and a body
- **THEN** the error message, the recorded failure and the span attributes contain none of them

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

### Requirement: Effort score
The effort score of an answer SHALL be `Σ rank(level) × P̂(level)` rounded to 3 decimals, with ranks `low` 0, `medium` 1, `high` 2 and `xhigh` 3 and `P̂` the answer's probabilities restricted to the offered levels and renormalised to sum 1. An answer with no probabilities, or whose offered probabilities sum to 0, MUST have no score.

#### Scenario: Score from probabilities
- **WHEN** the offered levels are `low`, `medium`, `high` and `xhigh` with probabilities 0.1, 0.2, 0.5 and 0.2
- **THEN** the score is 1.8

#### Scenario: Probabilities are renormalised
- **WHEN** the offered levels are `low`, `high` and `xhigh` and the answer is valid with probabilities 0.1, 0.5 and 0.4 (sum 1)
- **THEN** the score is 2.2, with the ranks of `high` and `xhigh` unchanged; probabilities that sum to 0.8 are scaled to sum 1 first

#### Scenario: No probabilities
- **WHEN** the answer carries only an effort
- **THEN** it has no score

### Requirement: Effort level from cut points
The score mapping is part of the decider's decision, not a rule that overrides it. It SHALL apply to an effort decision (kind `effort`) and to the effort of a session decision. The level SHALL be taken from the score and the cut points `lowMax`, `mediumMax` and `highMax` of the project mode: `low` at or below `lowMax`, otherwise `medium` at or below `mediumMax`, otherwise `high` at or below `highMax`, otherwise `xhigh`. For an effort decision, a current level of `max` or one the request did not offer SHALL be treated as `xhigh` for this comparison, and when the mapped level is below the session's current level, the score MUST also be at most the upper cut of the target level minus `lowerMargin`, otherwise the current level is kept. A session decision has no current level, so no lowering check applies. A level that the request did not offer MUST be replaced by the nearest offered level, the lower one on a tie, before the lowering check. An answer without a score SHALL use its own level as is. The cut points and the margin MUST come from stored parameters, not from constants in the logic.

#### Scenario: Seed cut points
- **WHEN** no parameter was edited and scores 0.3, 0.7, 1.5 and 2.5 are mapped in mode `standard`
- **THEN** the levels are `low`, `medium`, `high` and `xhigh`

#### Scenario: Score at a cut goes to the lower level
- **WHEN** the score is exactly 0.38 with the seed cut points
- **THEN** the level is `low`

#### Scenario: Lowering needs the margin
- **WHEN** the current level is `high`, the score is 0.95 (target `medium`, upper cut 0.98) and `lowerMargin` is 0.1
- **THEN** the level stays `high`; with score 0.85 (at most 0.98 − 0.1) it becomes `medium`

#### Scenario: Raising has no margin
- **WHEN** the current level is `low` and the score is 1.44
- **THEN** the level is `high`

#### Scenario: Edited parameters are used
- **WHEN** `highMax` is stored as 2.2 and the score is 2.0
- **THEN** the level is `high`, where the seed cut points would give `xhigh`

#### Scenario: Level without a score
- **WHEN** an answer carries effort `high` and no probabilities
- **THEN** the level is `high`, with no score

#### Scenario: Unoffered level is moved to the nearest
- **WHEN** the score maps to `medium` and only `low`, `high` and `xhigh` are offered
- **THEN** the level is `low`

#### Scenario: Session decision has no margin
- **WHEN** a session decision's effort score is 0.95 in mode `standard` with the seed parameters
- **THEN** the effort is `medium`

### Requirement: Effort parameter seed
The store SHALL seed, for each project mode `budget`, `standard` and `premium`, `lowMax` 0.38, `mediumMax` 0.98, `highMax` 1.83 and `lowerMargin` 0.1, and MUST NOT overwrite a stored value when it seeds again. A stored value MUST be refused with `invalid-parameters` unless the cuts are finite numbers from 0 to 3 in the order `lowMax` < `mediumMax` < `highMax` and the margin is a finite number from 0 to 1. The seed SHALL be documented as taken from a pi coding workload, not from livespec.

#### Scenario: Seeding twice keeps edits
- **WHEN** `mediumMax` of `standard` is edited to 1.5 and the store is seeded again
- **THEN** `mediumMax` is still 1.5

#### Scenario: Cuts out of order are refused
- **WHEN** `lowMax` 1.5 and `mediumMax` 1.2 are stored for a mode
- **THEN** the result is `invalid-parameters` and the stored values are unchanged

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

### Requirement: Build-mode and scoring decisions
The service SHALL ask the list for a build mode per unit and for a model scoring, with the same walk, validation, recording and event as a session decision. A build-mode decision whose entries all failed SHALL be answered by the rules thunk of the caller. A scoring whose entries all failed MUST NOT use rules: the result is an error with code `unavailable`, and the decision is still recorded and published with entry `rules`. The service MUST NOT write a scoring into the pool; the caller applies it through `model-pools`, which keeps user values.

#### Scenario: Build mode answered by an entry
- **WHEN** entry A answers a build-mode request with `subagent`
- **THEN** the decision is `subagent`, entry `A`, and the rules thunk is never called

#### Scenario: Build mode falls back to rules
- **WHEN** every entry fails a build-mode request
- **THEN** the rules thunk is called once and its build mode is the decision with entry `rules`

#### Scenario: Scoring with all entries failed
- **WHEN** every entry times out on a scoring request
- **THEN** the result is an error with code `unavailable`, and one decision with entry `rules` and the failed entries is recorded

#### Scenario: Scoring is returned, not applied
- **WHEN** entry A answers a scoring request
- **THEN** the service returns the scoring and no pool value changes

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

### Requirement: Decider list reads
The service SHALL provide `listDeciders()`, returning every entry (id, URL, model, key variable name, timeout, enabled, position) and the strategy in one call and one store read per table, and `listDecisions(changeId)`, returning the recorded decisions of a change in time order, each with kind, answering entry or `rules`, failed entries, request id and instant, in one call and one read per table. Neither read MUST return a key value, and the number of reads MUST NOT depend on the number of rows.

#### Scenario: List with strategy
- **WHEN** three entries and strategy `round-robin` are stored
- **THEN** `listDeciders()` returns the three entries in position order and the strategy, with no key value

#### Scenario: Decisions of a change
- **WHEN** a change has five recorded decisions and another change has two
- **THEN** `listDecisions` of the first returns its five in time order and none of the other's

#### Scenario: Reads do not grow with rows
- **WHEN** `listDecisions` runs against 5 and against 500 decisions with a counting store
- **THEN** both calls perform the same number of store reads

### Requirement: Traced decisions
Each decision SHALL run inside a span of the injected `Tracer` named `deciders.<kind>` (`session`, `effort`, `build-mode`, `scoring`), with the answering entry as attribute `decider.entry` and, when the decision failed, its error code as attribute `error.code`. Each asked entry SHALL be logged through the injected `Logger` with its id and outcome, and MUST NOT log the key, a header or the body.

#### Scenario: Span of a decision
- **WHEN** a session decision is answered by entry `B`
- **THEN** the tracer recorded one span `deciders.session` with attribute `decider.entry` equal to `B`

#### Scenario: Failed scoring span
- **WHEN** a scoring fails with every entry
- **THEN** the span `deciders.scoring` has attribute `error.code` equal to `unavailable`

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
A tier or effort question with exactly one offered level SHALL NOT be sent: its answer SHALL be that level with probability 1. After the policy of "Effort re-decision policy" (the fix-round-5 rule first, then a `keep` for an ineligible session or an empty batch), an effort decision request whose offerable efforts are exactly one level SHALL therefore call no entry: its decision SHALL be that level, whatever the current level, with no score, no lowering check and no risk floor (the floor cannot raise above the only offered level), recorded and published with entry `rules` as a decision made by policy (a non-null answer with that level and reason `single offered level`), and its triggers SHALL count as decided. An effort decision request with no offerable effort (a model offering only `max`) SHALL keep the current level as the policy's `keep`: no call and no record, so its triggers are settled as kept by the caller, as for any `keep`.

#### Scenario: Single offered effort is not asked
- **WHEN** a session request offers the effort `high` only
- **THEN** no `effort` question is sent and the decision answer holds effort `high` with probability 1

#### Scenario: Single offered effort at a re-decision
- **WHEN** an effort decision for a `chat` batch is asked for a model whose offerable efforts are `high` only, at current level `high`
- **THEN** no entry is called, one decision with entry `rules`, level `high` and the `chat` trigger is recorded as a no-op, and a repeated request for that trigger id returns it without a call

#### Scenario: No offerable effort keeps the level
- **WHEN** an effort decision for a `chat` batch is asked at current level `high` for a model whose only effort is `max`
- **THEN** no entry is called, no decision is recorded, and the policy returns `keep`

#### Scenario: Fix round five wins over a single offered level
- **WHEN** an effort decision is asked at fix round 5 for a model whose offerable efforts are `high` only and which supports `max`
- **THEN** the level is `max`, recorded with the fix-round-5 reason

#### Scenario: Single offered effort below the current level
- **WHEN** an effort decision for a `gate` batch carrying the signal `migration` is asked at current level `xhigh` for a model whose offerable efforts are `medium` only
- **THEN** no entry is called and the level becomes `medium`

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
- **WHEN** entry A answers a session request carrying the signal `migration`, its only candidate is `frontier` while a lower tier is requested, and the rules decide
- **THEN** the record holds entry `rules`, `answeredBy` `A`, and no risk block

#### Scenario: Effort decision records its risk answers
- **WHEN** an effort decision of a session at `medium` with no signal is answered with a score that maps to `medium`, `risk:irreversible` 0.2 and `risk:security` 0.9
- **THEN** its risk block holds no signal, both probabilities, threshold 0.7 and floor from `medium` with cause `answer`

### Requirement: Fix round words
The fix round of a session or effort request, which is the unit's round number, SHALL be sent as `first attempt` for round 1, `retry after one failure` for round 2 and `retry after several failures` from round 3.

#### Scenario: Words by round
- **WHEN** requests with fix rounds 1, 2, 3 and 4 are sent
- **THEN** they hold `first attempt`, `retry after one failure`, `retry after several failures` and `retry after several failures`

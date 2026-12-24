# usage-metrics Specification

## Purpose

Defines `@livespec/usage`: the store of per-step usage records behind `UsagePort`, model prices from pi's model registry with user overrides and aliases, exact cost and token aggregates in which an unpriced model is never counted as zero, workflow facts projected from domain events in the same transaction, the workflow metrics computed from records and facts (cost per change, phase, merged change, unit and round; unit rounds; reviews, stuck requests and decider fallbacks; cache hit rate and cache loss after effort changes; tier mix; time per phase and waiting for the user), and the usage settings with the retention sweep.

## Requirements

### Requirement: Usage package
The repository SHALL contain the workspace package `@livespec/usage` at `packages/usage`, following the workspace package conventions, with the entries `.` (domain, store and services) and `./testing` (fakes). Modules under `src/domain/` MUST import only `@livespec/contracts` and relative modules, and MUST NOT call `Date.now()`, `new Date()` without arguments, `Math.random()`, `crypto.randomUUID()`, `Bun.*` or `process.*`.

#### Scenario: Entries resolve
- **WHEN** a test in another workspace imports `UsageReports` from `@livespec/usage` and `StaticPriceCatalog` from `@livespec/usage/testing`, and `task check` runs
- **THEN** both imports resolve and the check passes

#### Scenario: Impure domain code is refused
- **WHEN** a module under `packages/usage/src/domain/` calls `Date.now()`, uses `process.env` or imports `kysely` or a `node:` module
- **THEN** the repository guard test fails naming that module

### Requirement: SQLite usage records
The package SHALL provide a `UsagePort` adapter that stores usage records in the app's SQLite store under the migration module `usage`, and it SHALL pass `describeUsageContract`. Token counts and the duration MUST be non-negative integers; the adapter SHALL throw on a record that breaks this and store nothing, because producers are application code, not user input.

#### Scenario: Adapter passes the port contract
- **WHEN** `task test:unit` runs the usage contract suite against the SQLite adapter on a test store
- **THEN** every case passes

#### Scenario: Records survive a restart
- **WHEN** a record is stored, the store is closed and reopened on the same file
- **THEN** listing returns the record with equal fields

#### Scenario: Negative token count is rejected
- **WHEN** a record with `output: -1` is recorded
- **THEN** the call throws and listing returns nothing

### Requirement: Record attribution is the producer's
Each usage record SHALL be attributed by its own fields (project, optional Shaping, change, unit, session, phase kind, role or `decider`, agent, model, tier, effort); the module MUST NOT infer a record's phase, unit or tier from its session or from other records.

#### Scenario: Steps of one session keep their own phase and unit
- **WHEN** one session records a step with phase `build` and unit U1, then a step with phase `review` and no unit
- **THEN** grouping by phase puts the steps in `build` and `review`, and grouping by unit puts only the first under U1

### Requirement: Model prices
The module SHALL price a model from pi's model registry in USD per million tokens for input, output, cache read and cache write, choosing the highest registry tier whose input threshold is below the record's input plus cache tokens. Unless an override or alias prices it, a model absent from the registry or listed with all four base rates zero MUST be unpriced.

#### Scenario: Registry price
- **WHEN** a record of `anthropic/claude-opus-5-5` with 1,000,000 input, 1,000,000 output, 1,000,000 cache read and 1,000,000 cache write tokens is priced, and the registry lists it at 4, 20, 0.2 and 5 USD per million
- **THEN** its cost is 29.2 USD from the registry

#### Scenario: Tier threshold
- **WHEN** a model has base input rate 0.11 and a tier above 100,000 input tokens with input rate 0.55, and a record has 150,000 input tokens and nothing else
- **THEN** its cost is 0.0825 USD

#### Scenario: Zero registry rates are unpriced
- **WHEN** a record's model is listed in the registry with all four rates 0 and no override exists
- **THEN** its cost is unpriced

#### Scenario: Unknown model is unpriced
- **WHEN** a record's model is not in the registry and has no override or alias
- **THEN** its cost is unpriced

### Requirement: Model id lookup
A model id of the form `<provider>/<id>` SHALL be looked up exactly in that provider; a bare id SHALL match only when every registry entry with that id has the same rates, and MUST be unpriced otherwise.

#### Scenario: Ambiguous bare id
- **WHEN** a record has the bare id `gpt-4o` and two providers list it at different rates
- **THEN** its cost is unpriced

#### Scenario: Unambiguous bare id
- **WHEN** a record has a bare id that one provider lists
- **THEN** it is priced with that provider's rates

### Requirement: Price overrides and aliases
The user SHALL be able to set, replace and remove a price override per model id (four rates, each a finite number of at least 0) and an alias mapping one model id onto another. Pricing SHALL follow a record's alias once, then use the override of the resolved id, then the registry, also for records stored before. An all-zero override SHALL be a price of zero. A self alias or a negative or non-finite rate MUST be refused with `invalid-price`, whose details carry one issue `{ path, message }` for every refused field (`modelId`, `rates`, `rates.input`, `rates.output`, `rates.cacheRead`, `rates.cacheWrite`, `from`, `to`). Setting or removing an override or alias that changes what is stored SHALL publish the app event `usage.settings-changed` with `changed` `priceOverride` or `modelAlias` after the change is stored; a refused or unchanged call MUST publish nothing.

#### Scenario: Override wins over the registry
- **WHEN** an override of 1, 1, 1, 1 USD per million is set for a registry model and a record with 1,000,000 input tokens is priced
- **THEN** its cost is 1 USD from the override

#### Scenario: Alias maps onto a priced model
- **WHEN** `my-proxy/opus` is aliased to `anthropic/claude-opus-5-5` and a record of `my-proxy/opus` is priced
- **THEN** it is priced with the rates of `anthropic/claude-opus-5-5`

#### Scenario: Aliases are followed once
- **WHEN** `a/x` is aliased to `b/y`, `b/y` is aliased to `a/x`, and only `b/y` has an override
- **THEN** a record of `a/x` is priced with `b/y`'s override and a record of `b/y` is priced as `a/x` without following further

#### Scenario: Free model by override
- **WHEN** a model with all-zero registry rates gets an override of all zeros
- **THEN** its records cost 0 USD and are not unpriced

#### Scenario: Invalid price is refused
- **WHEN** an alias from `a/x` to `a/x`, or an override with a rate of -1 or `NaN`, is set
- **THEN** the result is an error with code `invalid-price` and nothing is stored

#### Scenario: Refused price names its fields
- **WHEN** an override with `rates.input` of -1 and `rates.output` of `NaN` is set, and an alias from `a/x` to `a/x` is set
- **THEN** the first error has issues at `rates.input` and `rates.output`, and the second has an issue at `to`

#### Scenario: Removing an override restores the registry price
- **WHEN** an override is set and then removed and a record of that model is priced
- **THEN** it is priced from the registry

#### Scenario: Price change is announced
- **WHEN** an override is set, an alias is set and an override that does not exist is removed
- **THEN** `usage.settings-changed` is published with `changed` `priceOverride` and then with `modelAlias`, and nothing is published for the removal

#### Scenario: Refused price publishes nothing
- **WHEN** an invalid override is set
- **THEN** no `usage.settings-changed` event is published

### Requirement: Exact cost arithmetic
Cost SHALL be computed per record as an integer number of nano-USD: each of the four token kinds is rounded to the nearest nano-USD, halves upward, then summed. Every total and subtotal SHALL be the integer sum of the costs of its records.

#### Scenario: Totals equal the sum of their rows
- **WHEN** 1,000 records with varied models and tokens are aggregated by day and by model
- **THEN** in each grouping the total priced cost, the total of each token kind and the unpriced count equal the sums over the rows

### Requirement: Unpriced is never zero
Every reported cost (aggregate row, total, per-change, per-phase, per-unit and per-round cost, cost per merged change) SHALL have a status: `priced` with its cost when all its records are priced, `partial` with the cost of its priced records and the number of unpriced records, or `unpriced` with the number of unpriced records and no cost value. Token totals SHALL include all records. An unpriced record MUST NOT be added to a cost as zero.

#### Scenario: Mixed row
- **WHEN** a day has one record costing 2 USD and one unpriced record
- **THEN** that day's row is `partial` with a cost of 2 USD, an unpriced count of 1 and the tokens of both records

#### Scenario: All unpriced row
- **WHEN** a model's only records are unpriced and costs are grouped by model
- **THEN** that model's row is `unpriced` with its unpriced count and tokens and has no cost value

#### Scenario: All unpriced total
- **WHEN** every record of a window is unpriced
- **THEN** the total is `unpriced` and has no cost value

### Requirement: Usage aggregates
The module SHALL aggregate records in a half-open time window, optionally filtered by project or change, grouped by `day` (in a given IANA time zone, UTC by default), `provider` (the model id before the first `/`, otherwise the agent id), `agent`, `model`, `tier`, `role`, `project`, `change` or `phase`. A record without the grouped attribute SHALL go to a row with no key. Each row SHALL carry its cache hit rate: cache read over input plus cache read, none when both are zero. When a second grouping (`stackBy`) is given, each row SHALL carry its sub-rows by that grouping, built the same way (key, cost, tokens, record count, cache hit rate), and the cost, the tokens and the record count of a row MUST equal the sums over its sub-rows; without `stackBy`, rows MUST carry no sub-rows. `UsageReports.costs` SHALL accept the `agent` grouping and an optional `stackBy` of any grouping and return the aggregate built this way.

#### Scenario: Filters narrow the records
- **WHEN** records of projects P1 and P2 and of changes C1 and C2 in P1 are aggregated with project P1 and change C1
- **THEN** only the records of C1 are counted

#### Scenario: Days follow the time zone
- **WHEN** a record at 2026-01-01T23:30Z is grouped by day in `Asia/Ho_Chi_Minh`
- **THEN** it is in the row for 2026-01-02

#### Scenario: Missing attribute keeps the record
- **WHEN** records with and without a tier are grouped by tier
- **THEN** the records without a tier are in a row with no key and the rows add up to all records

#### Scenario: Provider from the model id
- **WHEN** records of `anthropic/claude-x` and of bare `gpt-y` with agent `codex` are grouped by provider
- **THEN** the rows are `anthropic` and `codex`

#### Scenario: Group by agent
- **WHEN** records with agent `pi`, agent `codex` and no agent are grouped by agent
- **THEN** the rows are `codex`, `pi` and a row with no key

#### Scenario: Cache hit rate
- **WHEN** a row has 300 input and 700 cache read tokens
- **THEN** its cache hit rate is 0.7

#### Scenario: Days stacked by provider
- **WHEN** records of `anthropic/x` costing 1 USD and `openai/y` costing 2 USD on one day, and an unpriced `local/z` record on the next day, are grouped by day with `stackBy` provider
- **THEN** the first day's row is `priced` 3 USD with sub-rows `anthropic` 1 USD and `openai` 2 USD, and the second day's row is `unpriced` with one sub-row `local` that is `unpriced`

#### Scenario: Rows equal the sum of their sub-rows
- **WHEN** 1,000 records with varied models, providers and tokens are grouped by day with `stackBy` provider
- **THEN** in every row the priced cost, the unpriced count, each token kind and the record count equal the sums over its sub-rows, and the total equals the sum over the rows

#### Scenario: Costs report stacks by a second grouping
- **WHEN** `UsageReports.costs` is called with `groupBy` `day` and `stackBy` `provider` over stored records of two providers on one day
- **THEN** the result has one day row whose sub-rows are the two providers

#### Scenario: No stack without stackBy
- **WHEN** records are grouped by day without `stackBy`
- **THEN** no row carries sub-rows

### Requirement: Workflow facts
The module SHALL keep, in the transaction that records the event, a fact with the event's id and instant for: change created, phase entered, merged and abandoned; request opened and the end of its waiting; `review.finished`; `unit.attempt-finished`; `decider.decided`. The same event twice MUST keep one fact; a request's waiting SHALL end at the first of its answer, its withdrawal and, for a `shaping-review` request, its Request changes, which closes it; Request changes on any other request MUST NOT end its waiting. The end of a request never seen opened SHALL be ignored. Metrics SHALL select facts by instant, requests by their opening instant.

#### Scenario: Fact commits with its event
- **WHEN** a unit of work records `change.merged` and then throws
- **THEN** no merged fact exists for that change

#### Scenario: Same event once
- **WHEN** the same `review.finished` event and the same `unit.attempt-finished` event are each projected twice
- **THEN** findings per review counts the review once and rounds per unit counts the attempt once

#### Scenario: Answer closes the request fact
- **WHEN** `request.opened` at 10:00 and `request.answered` at 10:20 are recorded for one request
- **THEN** that request's fact has a waiting time of 20 minutes

#### Scenario: Closed review and withdrawal end the waiting
- **WHEN** a `shaping-review`, a `define-gate` and a `question` are opened at 10:00, changes are requested on the first two at 10:20, and the question is withdrawn at 10:30
- **THEN** the review waited 20 minutes, the question 30 minutes, and the Define gate is still open

### Requirement: Cost per change, phase and merged change
Workflow metrics SHALL report, for a window and an optional project or change, the cost of the window's records per change and per phase kind, and the cost per merged change: over the changes with a merged fact in the window, the cost of all their retained records, including records outside the window, divided by their number and rounded to the nanodollar, halves up, reported as none when no change merged. The records of all merged changes SHALL be read in one `UsagePort.list` call naming the changes.

#### Scenario: Cost per merged change
- **WHEN** change A (merged) costs 4 USD, change B (merged) costs 2 USD and change C (open) costs 10 USD
- **THEN** the cost per merged change is `priced` 3 USD

#### Scenario: No merged change
- **WHEN** no change merged in the window
- **THEN** the cost per merged change is none

#### Scenario: Merged changes are read in one call
- **WHEN** 20 changes merged in the window, each with records, and the workflow metrics are computed
- **THEN** the cost per merged change equals the sum of the 20 changes' costs divided by 20, and the records of the merged changes are read with one call to `list`

### Requirement: Unit rounds
Workflow metrics SHALL derive from `unit.attempt-finished` facts the first-attempt green rate (units whose round 1 is green over units with a round 1) and the rounds per unit (the highest round of each unit, averaged). They SHALL also report them per model and tier of each round's builder, per builder effort and per builder tier: the builder is the first record of the unit in that round, by instant then id, with role `implementer` or `main`; a round without one counts under no model, no effort and no tier. For the unit count, the findings per unit review and the mean cost per unit, a unit belongs to the group of its round-1 builder. Each group per builder effort and per builder tier SHALL carry its number of units, the findings per unit review (the mean of `findings` over the `review.finished` facts of its units that carry a `unitId`) and the mean cost per unit of its units as a cost summary, partial or unpriced when some records are unpriced, as for other costs.

#### Scenario: First attempt green rate
- **WHEN** U1 finishes round 1 green, U2 finishes round 1 red and round 2 green
- **THEN** the first-attempt green rate is 0.5 and the rounds per unit is 1.5

#### Scenario: Rates per builder model
- **WHEN** U1's round-1 implementer uses model M1 and its reviewer M3, and it finishes green, and U2's round-1 implementer uses M2 and it finishes red
- **THEN** the first-attempt green rate is 1 for M1 and 0 for M2, and M3 has no rate

#### Scenario: Rates per builder effort and tier
- **WHEN** U1's round-1 implementer runs at effort `medium` on a `broad` model and finishes green, and U2's at effort `high` on a `deep` model and finishes red
- **THEN** effort `medium` has 1 unit at first-attempt green 1, effort `high` 1 unit at 0, tier `broad` 1 unit at 1 and tier `deep` 1 unit at 0

#### Scenario: Findings and cost per builder group
- **WHEN** U1 (builder effort `medium`) has a unit review with 2 findings and records costing 3 USD, and U2 (builder effort `medium`) has a unit review with 0 findings and records costing 1 USD
- **THEN** effort `medium` has 2 units, findings per unit review 1 and mean cost per unit 2 USD

### Requirement: Cost per unit and round
Workflow metrics SHALL report the cost per unit and per round; a record of a unit belongs to round one plus the number of that unit's retained attempts finished strictly before the record's instant, including attempts before the window, and records after a unit's last finished attempt SHALL be reported apart.

#### Scenario: Cost per fix round
- **WHEN** U2 has a record before its round 1 finished, a record at the same instant round 1 finished and a record between round 1 and round 2
- **THEN** the first two records count to round 1 and the third to round 2

#### Scenario: Cost per unit
- **WHEN** U1 has records costing 1 USD and 2 USD
- **THEN** U1 costs 3 USD

### Requirement: Review, stuck and decider metrics
Workflow metrics SHALL report the stuck count (stuck requests opened in the window), the findings per review (the mean of `findings` over `review.finished` facts, also per persona), and per decider decision kind the answers per decider entry, the fallbacks (decisions answered by `rules`, counted only as fallbacks) and the failures per entry from `failedEntries`. Decider metrics SHALL be filtered by project only.

#### Scenario: Stuck count
- **WHEN** two stuck requests and one question are opened in the window
- **THEN** the stuck count is 2

#### Scenario: Findings per review
- **WHEN** a whole-change review recorded 4 findings and a unit review recorded 0
- **THEN** the findings per review is 2

#### Scenario: Decider fallbacks
- **WHEN** two session decisions are answered by entry `jev` and one by `rules` after `jev` failed
- **THEN** session decisions show 2 answers by `jev`, 1 fallback and 1 failure for `jev`

### Requirement: Cache metrics
Workflow metrics SHALL report the cache hit rate per role and per model, and count a cache loss after an effort change for a step whose effort differs from the previous step of the same session (steps ordered by instant, then id) while that step had cache reads and this step's cache read is below half of it, per model.

#### Scenario: Cache hit rate per role
- **WHEN** implementer records have 100 input and 900 cache read tokens and reviewer records 500 and 500
- **THEN** the cache hit rate is 0.9 for `implementer` and 0.5 for `reviewer`

#### Scenario: Cache lost after an effort change
- **WHEN** a session's step at effort `medium` reads 10,000 cache tokens and its next step at effort `high` reads 1,000
- **THEN** one cache loss after an effort change is counted for that model

#### Scenario: Same effort is not a loss
- **WHEN** the same drop happens without an effort change
- **THEN** no cache loss after an effort change is counted

### Requirement: Tier mix
Workflow metrics SHALL report the share of sessions per tier, taking each session's tier from its first record that has a tier and excluding decider records and records without a session; sessions with no tier count under no tier. When a target mix is given as a share per tier, the target SHALL be reported next to it.

#### Scenario: Mix against target
- **WHEN** a window has three `broad` sessions and one `deep` session and the target is `{ basic: 20, broad: 53, deep: 26, frontier: 1 }`
- **THEN** the mix is `{ basic: 0, broad: 75, deep: 25, frontier: 0 }` reported next to the target

### Requirement: Time per phase and waiting
Workflow metrics SHALL report the time spent per phase kind, from a phase entry to the next phase entry, the merge or the abandonment of the change, or the current instant when still open, and the time waiting for the user, from each request opened to the end of its waiting (see "Workflow facts"), with the number and age of requests still open.

#### Scenario: Time per phase
- **WHEN** a change enters `plan` at 10:00, `build` at 11:00 and merges at 14:00
- **THEN** `plan` took 1 hour and `build` 3 hours

#### Scenario: Open phase runs to now
- **WHEN** a change entered `review` at 10:00, is neither merged nor abandoned, and now is 13:00
- **THEN** `review` took 3 hours so far

#### Scenario: Open request ages
- **WHEN** a request opened at 09:00 is unanswered at 12:00
- **THEN** waiting reports one open request aged 3 hours

### Requirement: Usage settings
The module SHALL keep its settings in the store with a version: the retention in days, an integer from 1 to 3650, 92 by default. An update MUST name the version it was read at; an update at an older version SHALL be refused with `settings-conflict` and a retention outside the range with `invalid-settings`, whose details carry an issue `{ path, message }` at `retentionDays`. An update that stores a different retention SHALL publish the app event `usage.settings-changed` with `changed` `retentionDays` after it is stored; a refused update or one that leaves the retention as it was MUST publish nothing.

#### Scenario: Default retention
- **WHEN** usage settings are read from a new store
- **THEN** the retention is 92 days at version 1

#### Scenario: Stale update is refused
- **WHEN** two updates are made from version 1
- **THEN** the second is refused with `settings-conflict`

#### Scenario: Retention out of range
- **WHEN** the retention is updated to 0 or 3651
- **THEN** the update is refused with `invalid-settings` and the version is unchanged

#### Scenario: Refused retention names its field
- **WHEN** the retention is updated to 0
- **THEN** the error has one issue at `retentionDays`

#### Scenario: Retention change is announced
- **WHEN** the retention is updated from 92 to 30 days
- **THEN** `usage.settings-changed` is published with `changed` `retentionDays` after the update is stored

#### Scenario: Refused or unchanged update publishes nothing
- **WHEN** the retention is updated to 0, and then to the value it already has
- **THEN** no `usage.settings-changed` event is published

### Requirement: Retention
A retention sweep SHALL delete every usage record and workflow fact whose instant is older than the current instant minus the retention, and keep newer ones; metrics of a change whose early facts were deleted cover only its retained facts. The sweep SHALL run when started and then every 24 hours until stopped; a failed run SHALL be logged and MUST NOT stop later runs.

#### Scenario: Records older than the retention are removed
- **WHEN** the retention is 92 days and records exist at 93, 92 and 1 day before now and the sweep runs
- **THEN** the record at 93 days is deleted and the others remain

#### Scenario: Sweep repeats daily
- **WHEN** the sweep is started with a fake scheduler and 24 hours pass twice
- **THEN** it ran three times

#### Scenario: Failed run does not stop the sweep
- **WHEN** the first run fails and 24 hours pass
- **THEN** the failure is logged at `warn` and the second run deletes the old records

#### Scenario: Shorter retention applies on the next run
- **WHEN** the retention is updated to 30 days and the sweep runs
- **THEN** records older than 30 days are deleted

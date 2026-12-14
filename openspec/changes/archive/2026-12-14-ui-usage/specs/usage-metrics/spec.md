## MODIFIED Requirements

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

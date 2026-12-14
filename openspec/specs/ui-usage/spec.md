# ui-usage Specification

## Purpose

Defines the usage views of the livespec web UI: the app-level Usage page at `/usage` with Cost, Tokens and Breakdown views over 24h / 7d / 30d / 90d windows, a daily chart stacked by provider whose totals equal its sum, project and change filters kept in the URL, workflow metrics, and the price override, model alias and retention settings; unpriced usage labelled, never shown as zero; the batched per-change cost read and the Cost group component for one change; fixed request counts whatever the number of rows; and the shared mapping from domain errors to remote errors and form issues.

## Requirements

### Requirement: Usage page
The web app SHALL serve an app-level Usage page at `/usage`, linked as "Usage" from the home page, with the views `Cost`, `Tokens` and `Breakdown` and the windows `24h`, `7d`, `30d` and `90d` (defaults `Cost`, `7d`). A window SHALL end at the server's current instant, and days SHALL follow the browser's time zone. The page MUST state that costs are API-equivalent estimates, not a bill.

#### Scenario: Open the Usage page
- **WHEN** the user clicks "Usage" on the home page
- **THEN** the URL is `/usage`, the `Cost` view and the `7d` window are selected, and the page says costs are API-equivalent estimates

#### Scenario: Switch to the Tokens view
- **WHEN** the user selects the `Tokens` view
- **THEN** the URL has `view=tokens` and the page shows uncached input, output, cache read and cache write totals and the cache hit rate

#### Scenario: Choose a window
- **WHEN** usage exists 2 days and 10 days before now and the user selects the `30d` window
- **THEN** the URL has `window=30d` and the totals count both days, while the `7d` window counted only the first

### Requirement: Usage page state in the URL
The Usage page SHALL keep its view, window, Breakdown dimension (default `provider`) and filters in the URL parameters `view`, `window`, `by`, `project` and `change`, so a reload or a shared link MUST show the same state.

#### Scenario: State survives a reload
- **WHEN** the page is opened at `/usage?view=breakdown&window=30d&by=model` and reloaded
- **THEN** the `Breakdown` view, the `30d` window and the `model` dimension are selected

### Requirement: Stacked daily chart
The `Cost` and `Tokens` views SHALL show a daily chart with one bar per day of the window that has usage: in `Cost` each bar is split by provider, in `Tokens` by token kind (uncached input, output, cache read, cache write). Next to the chart the views SHALL show the window's totals; every total MUST equal the sum of the bars and of their segments, as computed by the usage module. Each bar MUST have an accessible label with its day and its total.

#### Scenario: Totals equal the sum of the chart
- **WHEN** the window has usage on 3 days by 2 providers and the user opens the `Cost` view
- **THEN** the total cost shown equals the sum of the 3 bars, and each bar's total equals the sum of its provider segments

#### Scenario: Cost bar split by provider
- **WHEN** a day has 1 USD of `anthropic` usage and 2 USD of `openai` usage
- **THEN** that day's bar has an `anthropic` segment of $1.00 and an `openai` segment of $2.00 and is labelled with $3.00

### Requirement: Unpriced usage is labelled
Every cost the page or the Cost group shows SHALL follow the cost status: a `priced` cost shows its amount; a `partial` cost shows its priced amount and the number of unpriced records; an `unpriced` cost reads "Unpriced" with the number of unpriced records. An unpriced model MUST NOT be shown as a zero cost, and a model with an all-zero override MUST be shown as $0.00, not as unpriced.

#### Scenario: Unpriced model is labelled
- **WHEN** usage of a model with no price exists and the user opens the `Breakdown` view by model
- **THEN** that model's row reads "Unpriced" with its record count, and no cost of $0.00 is shown for it

#### Scenario: Partial total
- **WHEN** the window has 2 USD of priced usage and one unpriced record
- **THEN** the total cost reads $2.00 and "+ 1 unpriced"

### Requirement: Usage filters
The page SHALL offer a project filter listing every project by `owner/name`, and, once a project is chosen, a change filter listing that project's changes by name. Choosing a filter MUST narrow every view and the workflow metrics to that project or change, except the decider metrics, which follow the project filter only; clearing it widens them again. A filter value that does not parse as an id SHALL be ignored.

#### Scenario: Filter by project
- **WHEN** usage of projects P1 and P2 exists and the user chooses P1 in the project filter
- **THEN** the URL has `project=<P1>` and the totals count only P1's usage

#### Scenario: Filter by change
- **WHEN** the user has chosen project P1 and chooses change C1 in the change filter
- **THEN** the URL has `change=<C1>` and the totals count only C1's usage

#### Scenario: Clear the project filter
- **WHEN** the project filter names P1 and the user chooses "All projects"
- **THEN** the URL has no `project` and the totals count the usage of P1 and P2

#### Scenario: Malformed filter is ignored
- **WHEN** the page is opened at `/usage?project=not-an-id`
- **THEN** no project is selected and the totals count all usage of the window

### Requirement: Breakdown view
The `Breakdown` view SHALL show one row per key of the chosen dimension (`provider`, `agent`, `model`, `tier`, `role`, `project`, `change` or `phase`) with its cost, its four token counts, its record count and its cache hit rate, sorted as the usage module returns them, and a total row. A row with no key MUST read "None"; project and change rows show their ids.

#### Scenario: Break down by model
- **WHEN** the user selects the `Breakdown` view and the `model` dimension
- **THEN** the URL has `by=model`, the table has one row per model with usage in the window, and its total row equals the sum of the rows

#### Scenario: Records without the attribute
- **WHEN** some records have no tier and the user breaks down by tier
- **THEN** those records are in a row reading "None"

### Requirement: Workflow metrics
The page SHALL show every metric of the usage module's `WorkflowMetrics` for the window and filters in six groups: Cost, Units, Reviews and decider, Cache, Tier mix and Time. A metric with no data MUST read "No data". When a project filter is set, the tier mix SHALL be shown next to the target of that project's mode.

#### Scenario: Metrics follow the window
- **WHEN** the window has two merged changes costing 4 USD and 2 USD and the user opens the Usage page
- **THEN** the workflow metrics show a cost per merged change of $3.00

#### Scenario: No merged change
- **WHEN** no change merged in the window
- **THEN** the cost per merged change reads "No data"

#### Scenario: Every metric group is shown
- **WHEN** the window has no usage and no workflow facts
- **THEN** the six metric groups are shown and each of their metrics reads "No data"

#### Scenario: Tier mix against the project mode
- **WHEN** the project filter names a project in mode `standard`
- **THEN** the tier mix is shown next to the target basic 20, broad 53, deep 26, frontier 1

### Requirement: Price settings
The page SHALL list the price overrides and model aliases and let the user set an override (model id and four rates in USD per million tokens), remove an override, set an alias (from and to model ids) and remove an alias, each through a form. After a successful form the price list and the costs shown on the page MUST be up to date without a page reload. A refused value MUST be shown on its field with the message of the usage module, and nothing is stored.

#### Scenario: Override prices an unpriced model
- **WHEN** a model is shown as "Unpriced" and the user sets an override of 1, 1, 1 and 1 USD per million for it
- **THEN** the override is listed, and the model's cost is shown in USD instead of "Unpriced" without a page reload

#### Scenario: Alias maps a model
- **WHEN** the user sets an alias from an unpriced model id to a priced model id
- **THEN** the alias is listed and the aliased model's usage is priced with the target's rates

#### Scenario: Remove an override
- **WHEN** the user removes an override
- **THEN** it is no longer listed and the model's cost falls back to its registry price or "Unpriced"

#### Scenario: Remove an alias
- **WHEN** the user removes an alias
- **THEN** it is no longer listed and the model's usage is priced by its own id again

#### Scenario: Refused rate is shown on its field
- **WHEN** the user submits an override with an input rate of -1
- **THEN** the input rate field shows an error and the override list is unchanged

#### Scenario: Self alias is refused
- **WHEN** the user submits an alias from `a/x` to `a/x`
- **THEN** the `to` field shows an error and no alias is stored

### Requirement: Retention setting
The page SHALL show the usage retention in days and let the user change it through a form that names the settings version it was read at. A retention outside 1–3650 MUST be shown on the retention field; a stale version MUST show "Settings changed since they were loaded. Reload and try again." and store nothing.

#### Scenario: Change the retention
- **WHEN** the user changes the retention from 92 to 30 days
- **THEN** the page shows 30 days after the form completes

#### Scenario: Retention out of range
- **WHEN** the user submits a retention of 0
- **THEN** the retention field shows an error and the retention stays 92 days

#### Scenario: Stale retention form
- **WHEN** the retention form is submitted with a settings version older than the stored one
- **THEN** the form fails with "Settings changed since they were loaded. Reload and try again." and the stored retention is unchanged

### Requirement: Batched per-change cost
The web app SHALL offer the cost, tokens, record count and cache hit rate of many changes at once through one `query.batch` remote function taking `{ projectId, changeId }`; it MUST call `UsageReports.costs` grouped by change once per project in the batch, over all retained records. A change with no records SHALL cost a `priced` 0; a malformed id SHALL give an invalid result.

#### Scenario: One service call per project
- **WHEN** the costs of 20 changes of one project and 3 changes of another are requested in one batch
- **THEN** `UsageReports.costs` is called twice and each change gets its own cost

#### Scenario: Change without usage
- **WHEN** the cost of a change with no usage records is requested
- **THEN** it is `priced` at 0 with no cache hit rate

#### Scenario: List cost does not grow with rows
- **WHEN** a list with a cost cell per row is rendered with 1 row and with 20 rows
- **THEN** both renders make the same number of remote requests and the same number of `UsageReports` calls

### Requirement: Cost group
The web app SHALL provide a Cost group component for one change, exported for the change dialog, that shows the change's total cost so far over all retained records, its cost per phase, its cost per unit and its cache hit rate, labelling unpriced costs as the page does. The development server SHALL show it in the fixture dialog of a fixture that names a change.

#### Scenario: Cost group of a change
- **WHEN** the user opens the fixture dialog of a change whose usage is 1 USD in phase `plan` and 2 USD in phase `build`, of which 2 USD in unit U1, with 600,000 input and 1,400,000 cache read tokens
- **THEN** the Cost group shows a total of $3.00, `plan` $1.00, `build` $2.00, U1 $2.00 and a cache hit rate of 70%

#### Scenario: Change without usage
- **WHEN** the user opens the fixture dialog of a change with no usage
- **THEN** the Cost group shows a total of $0.00 and "No data" for phases, units and cache hit rate

### Requirement: Usage page requests are fixed
Each view of the Usage page SHALL read its data with a fixed number of remote requests and service calls whatever the number of rows: the chart and totals with one costs query per window and filters, the Breakdown with one costs query per dimension, the workflow metrics with one query.

#### Scenario: One and twenty days of usage
- **WHEN** the `Cost` view is rendered for a window with usage on 1 day and again on 20 days
- **THEN** both renders make the same number of remote requests and the same number of `UsageReports` calls

### Requirement: Domain errors map to remote errors
The web app SHALL provide one shared mapping from a domain error to a remote result: in a `form`, an error whose details carry issues becomes `invalid` with one issue per entry at its field path, and one without issues becomes a form-level issue with its message; outside forms, an error becomes `error(status, message)` with the status given per code and 500 otherwise. Usage remote functions MUST use it, and an invalid query argument (an unknown time zone) MUST give status 400.

#### Scenario: Issues keep their paths
- **WHEN** an `invalid-price` error with issues at `rates.input` and `rates.output` is mapped in a form
- **THEN** the form fails validation with issues at the paths `rates.input` and `rates.output`

#### Scenario: Unknown time zone
- **WHEN** the costs query is called with the time zone `Mars/Base`
- **THEN** it fails with status 400

### Requirement: Usage remote functions follow the platform rules
Usage remote functions SHALL follow the remote-function rules of the platform design (`30-platform.md` §1b) that `ui-shell-dialogs` applies: a Valibot schema for every argument, services from the request scope, a trace span per call, and every form MUST declare what it changed.

#### Scenario: Usage calls are traced
- **WHEN** a client calls `getUsageCosts` on the compiled binary with telemetry on
- **THEN** the call has a span named `remote:<file>/getUsageCosts`

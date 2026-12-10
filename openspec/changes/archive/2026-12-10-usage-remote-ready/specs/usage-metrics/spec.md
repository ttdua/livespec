## MODIFIED Requirements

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

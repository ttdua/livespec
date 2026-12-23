## ADDED Requirements

### Requirement: Routing issue links
While the current routing of a message is `attach` with named issues, the routing log SHALL hold one link per named issue from the message to the change. Recording and redirecting SHALL update the links in the transaction that stores the routing: links of the routing before that are not in the new one are removed, new ones are added. A redirect that asks to keep the links SHALL remove none. Links kept that way MUST NOT be removed by a later redirect of the message.

#### Scenario: Attach with issues stores links
- **WHEN** `m-1` is recorded as `attach` to `c-1` with issues `[12, 9]`
- **THEN** `c-1` is linked to issues 9 and 12

#### Scenario: Redirect moves the links
- **WHEN** `m-1` is then redirected to `attach` on `c-2` with issues `[12]`
- **THEN** `c-1` has no link and `c-2` is linked to issue 12

#### Scenario: Kept links outlive later redirects
- **WHEN** `m-1`, attached to `c-1` with issues `[12]`, is redirected to `c-2` with issues `[12]` keeping the links, and then to `reply`
- **THEN** `c-1` is linked to issue 12 and `c-2` is not

#### Scenario: Other decisions link nothing
- **WHEN** `m-2` is recorded as `reply` with issues `[12]`
- **THEN** the record holds the issues and no change is linked

#### Scenario: Rolled back routing leaves no link
- **WHEN** a caller's unit records `m-1` as `attach` with issues `[12]` and then throws
- **THEN** no link and no effect is stored

### Requirement: Routing issue link effects
Every link added or removed SHALL enqueue, in the same transaction, one `routing.issue-link` effect with the project, the change and the issue. Its key SHALL name the project, the message, the number of the routing entry, the change and the issue. A redirect that leaves a link as it was MUST enqueue none for it. The package MUST NOT call a forge.

#### Scenario: Redirect enqueues both sides
- **WHEN** `m-1`, attached to `c-1` with issues `[12]`, is redirected to `attach` on `c-2` with issues `[12]`
- **THEN** the redirect enqueued one effect for `c-1` and issue 12 and one for `c-2` and issue 12

#### Scenario: Same change enqueues nothing
- **WHEN** `m-1`, attached to `c-1` with issues `[12]`, is redirected to `attach` on `c-1` with issues `[12]`
- **THEN** no effect is enqueued and `c-1` is still linked to issue 12

### Requirement: Change issue links read
The routing log SHALL return in one call a map from change id to the issue numbers linked to it in a project, distinct and ascending, without changes that have none. It MUST run one store query, whatever the number of messages and changes, and SHALL be traced as span `routing.change-issues`.

#### Scenario: Links of several messages are merged
- **WHEN** `m-1` and `m-2` are attached to `c-1` with issues `[12]` and `[9, 12]`, and `m-3` of another project is attached to a change with issues `[5]`
- **THEN** the map of the first project holds only `c-1` with `[9, 12]`, read with one store query

## MODIFIED Requirements

### Requirement: Inputs package
The system SHALL provide a workspace package `@livespec/inputs` that owns the Input queue and the routing records. It MUST store them in its own tables, added by a migration module named `inputs`, and its domain rules MUST import nothing but `@livespec/contracts` and perform no I/O, clock or randomness calls.

#### Scenario: Migrations create the tables
- **WHEN** a new test store is migrated with the `inputs` migration module
- **THEN** the Input, Input transition, routing record, routing redirect and routing issue link tables exist and the migration is recorded under the `inputs` module

#### Scenario: Domain stays pure
- **WHEN** the repository guard scans `packages/inputs/src/domain/`
- **THEN** it finds no import other than `@livespec/contracts` and relative paths, and no use of `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.`

### Requirement: Routing records
The routing log SHALL record, for one chat message of a project, the orchestrator's decision (`reply`, `command`, `attach` or `shape`), its reason, the quoted evidence from the message, the time from the `Clock`, and for `attach` the target change and optionally the Input created for it; for other decisions it MUST store no change and no Input. For any decision it SHALL store the named issues, when given: at most 20 distinct positive integers, an empty list being kept apart from none given. It MUST refuse with `invalid-routing` an unknown decision, an empty reason, empty evidence or an empty quote, an `attach` without a change and a list of issues outside those bounds; and with `already-routed` a second record for the same message.

#### Scenario: Attach is recorded
- **WHEN** message `m-1` is recorded as `attach` to change `c-1` with reason "explicit reference" and evidence `["@c-1 please also cover the CLI"]`
- **THEN** reading the record returns that decision, reason, evidence, change, input and time, with `current` equal to the original decision

#### Scenario: Invalid routing is refused
- **WHEN** a message is recorded as `attach` with no change, then with an empty reason, then with no evidence, then with an empty quote
- **THEN** each result is `invalid-routing` and nothing is stored

#### Scenario: Second record is refused
- **WHEN** message `m-1` is recorded twice
- **THEN** the second result is `already-routed` and the first record is unchanged

#### Scenario: Invalid issues are refused
- **WHEN** a message is recorded with issues `[0]`, then `[12, 12]`, then 21 numbers
- **THEN** each result is `invalid-routing` and nothing is stored

### Requirement: Routing redirects
Redirecting a routed message SHALL append a redirect with the new decision, the time from the `Clock`, the named issues when given, and for `attach` the target change and optionally an Input; for other decisions it MUST store no change and no Input. A redirect MUST be validated first and refused with `invalid-routing` for an unknown decision, an `attach` without a change or issues a record would refuse, and only then refused with `routing-not-found` when the message has no record. The record's `current` routing MUST be the latest redirect, or the original decision when there is none.

#### Scenario: Redirects are kept in order
- **WHEN** a message routed `reply` is redirected to `shape` and then to `attach` on change `c-2`
- **THEN** the record lists both redirects in order and `current` is `attach` on `c-2`

#### Scenario: Redirect without a record is refused
- **WHEN** message `m-9`, never recorded, is redirected
- **THEN** the result is `routing-not-found`

#### Scenario: Redirect to attach needs a change
- **WHEN** a recorded message is redirected to `attach` with no change
- **THEN** the result is `invalid-routing` and no redirect is stored

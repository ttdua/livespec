## MODIFIED Requirements

### Requirement: Reference resolution
The search service SHALL resolve a reference in a project to the item's current indexed snapshot (kind, id, version, title, path, text, state, open flag, update time) with status `current` when the indexed version equals the referenced version, `changed` when it differs, together with the referenced version, and status `missing` when the item is not indexed. Resolving a message SHALL resolve each of its chips in text order. The service SHALL also resolve many references at once (`resolveMany`) and the chips of many messages at once (`resolveTexts`): it MUST read the index with at most one item query per reference kind present, whatever the number of references, and each result MUST equal the result of resolving that reference alone. `resolveMany` SHALL return one resolution per input reference, in input order, duplicates included; `resolveTexts` SHALL return, per input message in input order, its chips in text order each with its resolution. Resolving an empty list SHALL run no query.

#### Scenario: Stale reference reports the change
- **WHEN** a reference to requirement `r1` at version 2 is resolved after the item was re-indexed at version 3
- **THEN** the status is `changed`, the referenced version is 2 and the item has version 3 with the new title and text

#### Scenario: Changed carries content, not a diff
- **WHEN** a reference at version 2 resolves as `changed`
- **THEN** the resolution carries the current snapshot and the referenced version only; earlier snapshots are not kept, so no diff is returned

#### Scenario: Current reference
- **WHEN** a reference to an item at its indexed version is resolved
- **THEN** the status is `current`

#### Scenario: Missing item
- **WHEN** a reference to an item that was never indexed, or was removed, is resolved
- **THEN** the status is `missing`

#### Scenario: Message chips are resolved in order
- **WHEN** a message with chips for `change c1@1` and `requirement r1@2` is resolved
- **THEN** two resolutions are returned in that order

#### Scenario: Many references use one query per kind
- **WHEN** 50 references of 3 kinds are resolved with `resolveMany` and the item queries are counted
- **THEN** at most 3 item queries run

#### Scenario: Many results equal single results in input order
- **WHEN** references that are current, changed and missing, in mixed kinds and with one duplicate, are resolved with `resolveMany`
- **THEN** the results are in input order and each equals the result of `resolve` for the same reference

#### Scenario: Many messages use one query per kind
- **WHEN** three messages with chips of two kinds are resolved with `resolveTexts` and the item queries are counted
- **THEN** at most 2 item queries run and each message returns its chips in text order with their resolutions

#### Scenario: Message resolution keeps its behaviour
- **WHEN** a message with chips is resolved with `resolveText`
- **THEN** the result equals the one `resolveTexts` returns for that message, with one query per kind

#### Scenario: Empty input runs no query
- **WHEN** `resolveMany` is called with no references, or `resolveTexts` with messages without chips
- **THEN** empty results are returned and no item query runs

### Requirement: Search and resolution are traced
Search and resolution SHALL each run in a span of the `Tracer` port, named `references.search` and `references.resolve` (one span per call, also when a message is resolved), with attribute `project.id` and, when a kind filter or a single reference is given, `reference.kind`. Resolving many references or many messages SHALL run in one span named `references.resolve-many` with attributes `project.id` and `reference.count`, the number of references resolved; this holds for `resolveTexts` also when it is given one message, while `resolveText` keeps span `references.resolve`.

#### Scenario: Search span
- **WHEN** `req:cap` is searched in project `p1` with a recording tracer
- **THEN** one `references.search` span is recorded with `project.id` `p1` and `reference.kind` `requirement`

#### Scenario: Resolve-many span counts chips
- **WHEN** `resolveTexts` resolves one message with two chips in project `p1` with a recording tracer
- **THEN** one `references.resolve-many` span is recorded with `reference.count` 2 and no `references.resolve` span

#### Scenario: Resolve-many span
- **WHEN** three references are resolved with `resolveMany` in project `p1` with a recording tracer
- **THEN** one `references.resolve-many` span is recorded with `project.id` `p1` and `reference.count` 3

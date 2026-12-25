# references-search Specification

## Purpose

Defines `@livespec/references`: references to any project item as `{ kind, id, version }` with a text form and message chips; a per-project SQLite FTS5 trigram index of item titles, paths and text, written by owning modules' item sources from the domain events of the same transaction; fuzzy, typo-tolerant search with kind prefixes and tiered ranking; and resolution of a reference that reports whether the item changed since the referenced version.

## Requirements

### Requirement: References package
The workspace SHALL contain `@livespec/references` at `packages/references`. Its root entry SHALL hold only code without runtime dependencies beyond `@livespec/contracts` (reference kinds, reference values, text and chip encoding, query parsing), so that browser code can import it; its `./server` entry SHALL hold the index storage, migrations, projector and search service; its `./testing` entry SHALL hold a configurable fake item source.

#### Scenario: Root entry is browser-safe
- **WHEN** the import graph of the root entry of `@livespec/references` is inspected
- **THEN** it imports nothing from `kysely`, `bun:sqlite`, `node:*` or `@livespec/store`

### Requirement: Reference kinds and prefixes
The package SHALL define the closed list of reference kinds with their short prefixes: `change` (`chg`), `shaping` (`sh`), `capability` (`cap`), `requirement` (`req`), `scenario` (`sc`), `unit` (`u`), `request` (`rq`), `finding` (`f`), `document` (`doc`), `issue` (`is`), `pull-request` (`pr`) and `session` (`s`). A kind name or its prefix SHALL identify the kind, case-insensitively.

#### Scenario: Prefix and name identify the same kind
- **WHEN** `req` and `Requirement` are looked up
- **THEN** both identify kind `requirement`

#### Scenario: Shaping kind
- **WHEN** `sh` and `shaping` are looked up, and the text `ref:shaping/s-1@2` is parsed
- **THEN** both identify kind `shaping`, and the reference is the Shaping `s-1` at version 2

#### Scenario: Unknown kind is refused
- **WHEN** `widget` is looked up
- **THEN** no kind is identified

### Requirement: Reference format
A reference SHALL be the value `{ kind, id, version }`, where `kind` is a reference kind, `id` is 1 to 200 characters without whitespace or control characters, and `version` is a positive integer. Its text form SHALL be `ref:<kind>/<id>@<version>` with every id character outside `A-Z a-z 0-9 - . _ ~` percent-encoded as UTF-8. Formatting then parsing SHALL return an equal reference.


#### Scenario: Round trip
- **WHEN** the reference `{ kind: "requirement", id: "rate-limit/per-ip-cap", version: 3 }` is formatted and the text is parsed
- **THEN** the text is `ref:requirement/rate-limit%2Fper-ip-cap@3` and parsing returns an equal reference

#### Scenario: Reserved characters are encoded
- **WHEN** the reference `{ kind: "change", id: "a)b@c", version: 1 }` is formatted
- **THEN** the text is `ref:change/a%29b%40c@1` and parsing it returns an equal reference

### Requirement: Reference parsing
Parsing SHALL accept the text form, decoding any percent-encoding, and return the reference. Any other input MUST be refused with error code `invalid-reference`, without throwing.

#### Scenario: Lowercase escapes are decoded
- **WHEN** `ref:change/a%2fb@1` is parsed
- **THEN** it returns the change reference with id `a/b` and version 1

#### Scenario: Malformed text is refused
- **WHEN** `ref:widget/x@1`, `ref:change/x@0`, `ref:change/x` and `ref:change/@2` are parsed
- **THEN** each returns an `invalid-reference` error

### Requirement: Reference chips in messages
A chip SHALL encode a reference with a display label as `@[<label>](<reference text>)`, with `\` and `]` in the label escaped by a backslash. Extracting chips from a message SHALL return every well-formed chip in text order, with its label, reference and range as JavaScript string indices; text that only resembles a chip MUST be left as plain text and MUST NOT fail extraction. User messages, agent messages and widgets SHALL use the same chip encoding.

#### Scenario: Chips are extracted in order
- **WHEN** chips are extracted from `see @[Per-IP cap](ref:requirement/r1@2) and @[per-ip-cap](ref:change/c1@5)`
- **THEN** two chips are returned in that order with labels `Per-IP cap` and `per-ip-cap` and references `requirement r1 v2` and `change c1 v5`

#### Scenario: Label with brackets round-trips
- **WHEN** a chip with label `a]b\c` is encoded and extracted again
- **THEN** the extracted label is `a]b\c`

#### Scenario: Broken chip stays text
- **WHEN** chips are extracted from `@[x](ref:change/c1) and @[y](ref:widget/w@1)`
- **THEN** no chip is returned

### Requirement: Search index
The server entry SHALL provide migrations of module `references` that create a per-project index of items, keyed by project, kind and item id, holding version, title, path, text, state, an open flag and the last update time, with a SQLite FTS5 full-text index using the `trigram` tokenizer over title, path and text. Indexed text MUST be truncated to 32 000 characters.

#### Scenario: Index tables exist after migration
- **WHEN** a test store is migrated with the `references` migrations
- **THEN** the item table and its FTS5 table exist and the FTS5 table uses the `trigram` tokenizer

### Requirement: Item sources
An owning module SHALL make its items referenceable by providing an item source: a name, the domain event types it handles, and a read function that, given the transaction and one event, returns index operations, each either an upsert of an item (kind, id, version, title, path, text, state, open flag, update time) or a removal by kind and id. The item's project MUST be the event's `projectId`.

#### Scenario: Fake source upserts an item
- **WHEN** the fake item source is configured to return an upsert for `change.created` and a unit records a `change.created` event in project `p1`
- **THEN** after commit the item is in the index of project `p1` only

### Requirement: Index updated in the same transaction
The references projector SHALL apply the index operations of every event a unit records, in recording order and, per event, in item source order, inside the unit's transaction before it commits. When the unit rolls back, no index change of that unit MUST remain. When an item source throws, the unit MUST roll back and the error MUST name the source. An upsert SHALL replace the item with the same project, kind and id; removing an absent item SHALL do nothing.

#### Scenario: Index and item commit together
- **WHEN** a unit inserts an item row, records the event its source maps to an upsert, and commits
- **THEN** a search issued after commit finds the item, and a projector attached after the references projector reads the indexed item through the unit's transaction before commit

#### Scenario: Rolled-back unit leaves no index entry
- **WHEN** a unit records an event its source maps to an upsert and then throws
- **THEN** the index contains no entry for that item

#### Scenario: Failing source rolls the unit back
- **WHEN** an item source named `docs` throws while a unit that inserted a row commits
- **THEN** the row is not stored, no index change remains, and the error message names `docs`

#### Scenario: Removal drops the item
- **WHEN** an indexed item is removed by a later event
- **THEN** searches and resolution no longer return it

### Requirement: Fuzzy search
The search service SHALL search the index of one project and return at most the requested number of results (default 20; a limit below 1 or above 50 is clamped to that range), each with kind, id, version, title, path, state, open flag and reference text. Matching SHALL be case-insensitive and SHALL find an item whose title, path or text contains the term, or whose title is a fuzzy title match.


#### Scenario: Typo finds the item
- **WHEN** project `p1` has an item titled `Per-IP cap` and the query is `per-ip cpa`
- **THEN** that item is among the results

#### Scenario: Every term word must match
- **WHEN** the only indexed item is titled `Cache warmup` with empty path and text, and the query is `cache zzz`
- **THEN** no result is returned

#### Scenario: Other projects are invisible
- **WHEN** an item matching the query exists only in project `p2` and project `p1` is searched
- **THEN** no result is returned

#### Scenario: Unrelated text returns nothing
- **WHEN** the only indexed item is titled `Per-IP cap` and the query is `zebra`
- **THEN** no result is returned

#### Scenario: Text match
- **WHEN** an item's title is `Per-IP cap` and its text contains `rejects 101st request`, and the query is `101st`
- **THEN** that item is among the results

### Requirement: Fuzzy title matching
A title SHALL be a fuzzy title match for a term when every word of the term (split on characters other than letters and digits) equals a title word, starts a title word, or, when it has at least three characters, is one edit away from a title word: one substituted, missing, extra or transposed adjacent character. Typo matching SHALL consider every title of the searched project and kind, not only full-text candidates.

#### Scenario: Transposition in a short title
- **WHEN** an item titled `Cache warmup` is indexed and the query is `cahce`
- **THEN** that item is among the results

### Requirement: Kind prefixes and short queries
A query MAY start with `<kind or prefix>:`, which SHALL restrict results to that kind; an unknown prefix SHALL be treated as part of the term. A term shorter than three characters SHALL match items whose title or path has a word starting with the term. An empty term SHALL list the items of the kind, or all items, in ranking order. A query without a kind prefix MUST NOT return items of kind `issue` or `pull-request`.

#### Scenario: Kind prefix filters
- **WHEN** a change and a requirement both titled `rate limit` are indexed and the query is `req:rate limit`
- **THEN** only the requirement is returned

#### Scenario: Unknown prefix is part of the term
- **WHEN** an item titled `todo: cleanup` is indexed and the query is `todo: clean`
- **THEN** that item is among the results

#### Scenario: Empty term lists the kind
- **WHEN** two changes and one unit are indexed and the query is `chg:`
- **THEN** exactly the two changes are returned

#### Scenario: Short term matches word prefixes
- **WHEN** units titled `Retry-After header` and `Per-IP cap`, both with an empty path, are indexed and the query is `u:re`
- **THEN** only `Retry-After header` is returned

#### Scenario: Issues need their prefix
- **WHEN** a change and an issue both titled `rate limit` are indexed, and the queries `rate limit`, an empty query and `is:rate limit` are searched
- **THEN** the first two return only the change and the third only the issue

### Requirement: Search ranking
Results SHALL be ordered by match tier: first titles containing the term, then fuzzy title matches, then items matched only in path or text. Each item SHALL appear once, in its best tier. Within a tier, open items SHALL rank before closed ones, then more recently updated items before older ones, then by title.

#### Scenario: Exact title beats fuzzy
- **WHEN** an item titled `cache warmup`, an item titled `cache wramup` and an item titled `Notes` whose text contains `cache warmup` are indexed, all closed and the last two updated most recently, and the query is `cache warmup`
- **THEN** the order is `cache warmup`, `cache wramup`, `Notes`

#### Scenario: Weak typo still beats text
- **WHEN** a closed item titled `Retry headr` updated at 09:00 and an open item titled `Notes` updated at 11:00 whose text contains `retry header` are indexed, and the query is `retry header`
- **THEN** `Retry headr` precedes `Notes`

#### Scenario: Item appears once
- **WHEN** an item titled `cache warmup` whose text also contains `cache warmup` is indexed and the query is `cache warmup`
- **THEN** it is returned exactly once

#### Scenario: Open and recent first
- **WHEN** three changes titled `cache warmup` exist, one closed and updated last, one open updated at 10:00 and one open updated at 11:00, and the query is `chg:cache`
- **THEN** the order is the open one from 11:00, the open one from 10:00, then the closed one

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

### Requirement: Forge item of a reference
The root entry SHALL give the forge item, its kind and its number, that a reference of kind `issue` or `pull-request` names, when the id is a positive integer of at most 9 digits without a leading zero. Any other reference SHALL name no forge item.

#### Scenario: Issue reference names an item
- **WHEN** the forge item of `ref:issue/12@1` is asked for
- **THEN** it is issue 12

#### Scenario: Other ids name no item
- **WHEN** the forge items of references `issue/legacy`, `issue/012`, `issue/0`, `issue/1234567890` and `change/12` are asked for
- **THEN** none of them names a forge item

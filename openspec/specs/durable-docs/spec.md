# durable-docs Specification

## Purpose

Defines durable docs as versioned records in SQLite: capability specs with requirements, scenarios and owned paths, product, constraints, glossary terms and decisions; a draft delta per change with base versions; validation; deterministic rendering to `specs/` markdown; spec locks (`lock`) and conflict detection (`detect`) for concurrent changes; and applying a delta on merge to produce new versions.

## Requirements

### Requirement: Durable doc records
The system SHALL store a project's durable docs as items of six kinds: capability (name, purpose, owned paths), requirement (capability, name, text, position, scenarios with WHEN and THEN lines), product (free text), constraints (free text), glossary term (term, definition) and decision (number, title, body, status `accepted` or `superseded`, successor decision when superseded). Names, titles, terms and scenario WHEN and THEN lines are single lines.

#### Scenario: Living docs list every kind
- **WHEN** a project has one living item of each kind and its living docs are read
- **THEN** the result holds that capability with its requirement and scenarios, the product text, the constraints text, the glossary term and the decision

### Requirement: Single product and constraints
A project SHALL have at most one product item and one constraints item. An add of the product or constraints MUST be refused with `invalid-op` when the project already has one, and SHALL take the project's product or constraints lock rather than a lock on the new item only.

#### Scenario: Second product add refused
- **WHEN** the project has a product item and a change writes an add of the product
- **THEN** the write fails with `invalid-op`

#### Scenario: Second product add fails on apply in detect mode
- **WHEN** in `detect` mode changes A and B each add the product and A is applied on merge
- **THEN** applying B fails with `invalid-docs`

#### Scenario: Concurrent product adds conflict
- **WHEN** a project has no product, change A writes an add of the product, and change B then writes an add of the product in `lock` mode
- **THEN** B's write fails with `spec-locked` naming A

### Requirement: Stable item identity
Each item MUST have a stable id that does not change when its name changes, so a rename keeps the item's history and lock.

#### Scenario: Rename keeps the item id
- **WHEN** a merged delta changes the name of capability `rate-limit` to `request-limits`
- **THEN** the capability has the same id as before and its history lists both names

### Requirement: Item versions
Every accepted edit of an item SHALL create a new version of that item: version 1 for a new item, the previous version plus one otherwise. A version MUST hold the full content of the item, whether it is removed, and the change that produced it. Earlier versions SHALL stay readable. The living docs SHALL be the latest version of each item that is not removed.

#### Scenario: History keeps old versions
- **WHEN** a requirement is added by one merged change and changed by a second merged change
- **THEN** its history has version 1 with the first text and version 2 with the second, each naming its change

#### Scenario: Removed item leaves the living docs
- **WHEN** a merged delta removes a glossary term
- **THEN** the term is absent from the living docs and its history ends with a removed version

### Requirement: Capability removal removes its requirements
Removing a capability SHALL also remove every requirement of that capability: the change's own operations on those requirements are dropped, the docs with the delta applied hold none of them, and applying the delta on merge SHALL create a removed version of each living requirement of the capability at that time. In `detect` mode a requirement whose version differs from the one it had when the removal was written, or that was added since, SHALL be reported as a conflict.

#### Scenario: Requirement added since the removal conflicts
- **WHEN** in `detect` mode change B removes capability `rate-limit`, and change A then adds requirement `Burst` to it and is applied on merge
- **THEN** B's conflicts list `Burst` with base version 0 and current version 1

#### Scenario: Requirements go with their capability
- **WHEN** a delta removes capability `rate-limit`, which has requirements `Per-IP cap` and `Burst`, and is applied on merge
- **THEN** neither requirement is in the living docs, each history ends with a removed version, and `specs/rate-limit/spec.md` is no longer rendered

### Requirement: Draft delta
Each change SHALL have a draft delta with at most one operation per item: add a new item, change an existing item, or remove an existing item. A change or remove operation MUST record the item's living version at the change's first write of it (its base version); an add records none. Writing a delta MUST NOT change the living docs. Every accepted write SHALL publish one `doc.delta-changed` event after commit, with the change id and the ids of the items whose operations the write put or dropped; a refused write MUST publish nothing. A discard SHALL publish one `doc.delta-changed` event listing the discarded operations' items, with no item ids when the delta was empty.

#### Scenario: Base version recorded
- **WHEN** a change writes a change operation for a requirement whose living version is 3
- **THEN** the delta holds that operation with base version 3 and the living docs still show version 3

#### Scenario: Accepted write publishes one event
- **WHEN** a change writes a change operation for a requirement
- **THEN** one `doc.delta-changed` event is published after the write commits, with that change id and that requirement's id

#### Scenario: Discard publishes delta-changed
- **WHEN** a change's delta is discarded
- **THEN** one `doc.delta-changed` event listing the discarded operations' items is published after commit, and a discard of an empty delta publishes one with no item ids

#### Scenario: Refused write publishes nothing
- **WHEN** a write is refused with `invalid-op` or `spec-locked`
- **THEN** no event is published

### Requirement: Repeated delta writes
A later write by the same change to an item in its delta SHALL replace the operation's content and keep its base version. A change of an item added by the same delta SHALL stay an add, and a removal of such an item SHALL delete the operation. A write that deletes the operation still publishes its `doc.delta-changed` event, listing the item.

#### Scenario: Second write keeps the base version
- **WHEN** in `detect` mode, the same change writes that requirement again after another change merged version 4 of it
- **THEN** the operation holds the new content and base version 3

#### Scenario: Removing an own addition drops it
- **WHEN** a change adds a glossary term and then removes the same term
- **THEN** its delta has no operation for that term

#### Scenario: Dropping an own addition publishes its item
- **WHEN** a change adds a glossary term and then removes the same term
- **THEN** the second write publishes a `doc.delta-changed` event listing the term's id

### Requirement: Write validation
A delta write SHALL be refused with `invalid-op` when the content is malformed (unknown kind or operation, wrong field type, a line break in a single-line field, a capability name that is not kebab-case), a changed or removed item is missing from the project or already removed (also by the same delta), or a requirement names a capability that exists neither in the project nor in the delta or that the delta removes. A remove of a decision, product or constraints MUST be refused.

#### Scenario: Decision removal refused
- **WHEN** a change writes a remove operation for a decision
- **THEN** the write fails with `invalid-op` and the delta is unchanged

#### Scenario: Change of a missing item refused
- **WHEN** a change writes a change operation for an item id that does not exist in the project
- **THEN** the write fails with `invalid-op`

### Requirement: Write check order
The `invalid-op` checks SHALL run before the lock check. A write that passes them SHALL be accepted even when the docs with the delta applied are invalid; validity is enforced on apply.

#### Scenario: Invalid draft is accepted
- **WHEN** a change writes an add of a requirement with no scenario
- **THEN** the write succeeds and validating the change's docs reports the missing scenario

### Requirement: Requirement validation
The validator SHALL check the living docs, or the living docs with a change's delta applied, and return one error per problem with a code, the rendered file path and the item id. It MUST report a requirement whose text has neither `SHALL` nor `MUST` as a whole, upper-case word, a requirement without a scenario, a scenario without a WHEN line or without a THEN line, and two requirements with the same name in one capability. Docs with no problem SHALL give an empty list.

#### Scenario: Requirement without a scenario fails
- **WHEN** a delta adds a requirement with text "The API SHALL cap requests." and no scenario, and the change's docs are validated
- **THEN** the result has an error for that requirement saying it has no scenario

#### Scenario: Requirement without SHALL or MUST fails
- **WHEN** a requirement text is "The API caps requests."
- **THEN** validation reports an error for that requirement

#### Scenario: Duplicate requirement names fail
- **WHEN** two requirements of one capability are both named `Per-IP cap`
- **THEN** validation reports an error naming the capability

#### Scenario: Valid docs give no errors
- **WHEN** a capability has one requirement with SHALL text and one scenario with a WHEN and a THEN line, and the glossary term has a definition
- **THEN** validation returns an empty list

### Requirement: Name and reference validation
The validator MUST report an empty name, two capabilities with the same name, two glossary terms whose names are equal ignoring case, more than one product or constraints item, a glossary term with an empty definition, two decisions with the same number, and a superseded decision whose successor does not exist.

#### Scenario: Undefined glossary term fails
- **WHEN** a glossary term `Unit` has an empty definition
- **THEN** validation reports an error for that term

#### Scenario: Missing successor fails
- **WHEN** decision 2 is superseded with no successor, or by an id that is not a decision of the project or the delta
- **THEN** validation reports an error for decision 2

#### Scenario: Superseding keeps the decision number
- **WHEN** a merged delta changes decision 2 to `superseded` by a new decision
- **THEN** decision 2 keeps number 2 and the new decision gets the next free number

### Requirement: Rendered file layout
The renderer SHALL turn the living docs, or the living docs with one change's delta applied, into a list of `specs/` files with path and content, in path order: `specs/<capability>/spec.md` per capability, `specs/product.md` and `specs/constraints.md` when present, `specs/glossary.md` when a term exists (lines `- **<term>**: <definition>`, terms in code-point order), and one decision file per decision.

#### Scenario: Capability spec layout
- **WHEN** capability `rate-limit` with paths `src/limits/**`, purpose "Caps requests." and requirement `Per-IP cap` with scenario `rejects 101st request` is rendered
- **THEN** `specs/rate-limit/spec.md` equals the expected fixture byte for byte, with front matter `paths`, `## Purpose`, `## Requirements`, `### Requirement: Per-IP cap` and `#### Scenario: rejects 101st request` with its WHEN and THEN lines

#### Scenario: Delta preview
- **WHEN** a change's delta adds a requirement and the change's docs are rendered
- **THEN** the capability's file contains the new requirement and a rendering of the living docs does not

### Requirement: Decision files
Each decision SHALL be rendered to `specs/decisions/NNNN-<slug>.md` with the number zero-padded to four digits and front matter `status` and, when superseded, `superseded_by`. The slug SHALL be the title in lower case with each run of characters outside `a-z0-9` replaced by `-` and leading and trailing `-` removed, or `decision` when that is empty. Pending decisions SHALL be rendered with the numbers they would get on merge.

#### Scenario: Decision file layout
- **WHEN** decision 2 titled "Use SQLite, not files!" is superseded by decision 5 and rendered
- **THEN** its file is `specs/decisions/0002-use-sqlite-not-files.md` and its front matter holds `status: superseded` and `superseded_by: 5`

#### Scenario: Pending decision gets its merge number
- **WHEN** the living docs have decisions 1 and 2 and a change's delta adds one decision
- **THEN** the change's rendering has `specs/decisions/0003-<slug>.md` for it

### Requirement: Deterministic rendering
The same records MUST always render to the same bytes: the output MUST NOT depend on storage or insertion order, time, locale or platform. Text SHALL use LF line endings and each file SHALL end with exactly one newline.

#### Scenario: Rendering twice gives identical bytes
- **WHEN** the same docs are rendered twice
- **THEN** both results have the same paths and byte-identical contents

#### Scenario: Insertion order does not matter
- **WHEN** two stores receive the same glossary terms and capabilities in different orders and each renders its living docs
- **THEN** the two renderings are byte-identical

#### Scenario: CRLF input is normalised
- **WHEN** a product text written with CRLF line endings is rendered
- **THEN** `specs/product.md` has LF line endings and one trailing newline

### Requirement: Spec locks in lock mode
When the project's `specConcurrency` is `lock` (the default), a change's first write for an item SHALL take a lock for that change. A write by another change that needs a lock held by a different change MUST be refused with `spec-locked` and the message `spec item locked by <change>`, and MUST NOT change any delta or lock. A change writing an item it already holds SHALL not be refused.

#### Scenario: Second change refused with the holder named
- **WHEN** change `add-cache` has written requirement `Per-IP cap` and change `fix-limits` writes the same requirement in `lock` mode
- **THEN** the write fails with `spec-locked`, the message names `add-cache`, and `fix-limits` has no operation for that requirement

#### Scenario: Refused write changes nothing
- **WHEN** a write is refused with `spec-locked`
- **THEN** the refused change's delta and locks are the same as before the write

### Requirement: Lock lifetime
A lock SHALL stay held when the change's operation for the item is later deleted, and SHALL be released only when the change is merged or its delta is discarded. A change's locks changing, by a write that takes a new lock or by a merge or discard that releases at least one, SHALL publish one `doc.locks-changed` event with the change id after commit; a write that takes no new lock publishes none.

#### Scenario: Lock outlives a dropped operation
- **WHEN** change A writes an add of glossary term `Unit` and then a remove of the same term
- **THEN** A's delta has no operation for `Unit` and the project's locks still list A on that item

#### Scenario: Lock released after discard
- **WHEN** change A holds a lock on a glossary term, A's delta is discarded, and change B then writes that term
- **THEN** B's write succeeds

#### Scenario: Lock released after merge
- **WHEN** change A holds the product doc lock, A's delta is applied on merge, and change B then writes the product doc
- **THEN** B's write succeeds with base version equal to A's new version

#### Scenario: New lock publishes locks-changed
- **WHEN** in `lock` mode change A writes an item it holds no lock on
- **THEN** one `doc.locks-changed` event with A's id is published after commit

#### Scenario: Rewrite without a new lock publishes none
- **WHEN** change A writes again an item it already holds
- **THEN** no `doc.locks-changed` event is published

#### Scenario: Release publishes locks-changed
- **WHEN** change A holds a lock and its delta is discarded
- **THEN** one `doc.locks-changed` event with A's id is published after commit

### Requirement: Lock granularity
A lock SHALL cover one requirement with its scenarios; the capability header for a change of purpose or paths; the whole capability for a rename or removal of the capability; one glossary term; one decision; the product doc; or the constraints doc. Adding a new item, other than the product or constraints, SHALL lock only that item. A whole-capability lock MUST conflict with another change's lock on that capability's header or any of its requirements, and the reverse.

#### Scenario: Different requirements do not conflict
- **WHEN** two changes write two different requirements of the same capability in `lock` mode
- **THEN** both writes succeed

#### Scenario: Capability rename blocked by a requirement lock
- **WHEN** change A holds a lock on a requirement of `rate-limit` and change B writes a rename of `rate-limit`
- **THEN** B's write fails with `spec-locked` naming A

#### Scenario: Rename blocked by a pending requirement add
- **WHEN** change A adds a new requirement to `rate-limit` and change B writes a rename of `rate-limit`
- **THEN** B's write fails with `spec-locked` naming A

#### Scenario: Requirement write blocked by a capability lock
- **WHEN** change A has written the removal of capability `rate-limit` and change B writes a requirement of `rate-limit`
- **THEN** B's write fails with `spec-locked` naming A

### Requirement: Conflict detection in detect mode
When the project's `specConcurrency` is `detect`, delta writes SHALL take no lock. The system SHALL report, on request and before applying a delta, every operation whose item's current version differs from its base version, or whose item was removed since, as a conflict with the item id, the base version and the current version.

#### Scenario: Moved base version is reported
- **WHEN** changes A and B both write requirement `Per-IP cap` at base version 1 in `detect` mode and A is applied on merge
- **THEN** the conflicts of B list `Per-IP cap` with base version 1 and current version 2

#### Scenario: No conflict when nothing moved
- **WHEN** change B's operations all have base versions equal to the current versions
- **THEN** B's conflict list is empty

#### Scenario: Removed item is reported
- **WHEN** in `detect` mode change B changes a glossary term at base version 1 and change A's merged delta removes that term
- **THEN** B's conflicts list the term with base version 1 and current version 2

#### Scenario: Detect mode takes no lock
- **WHEN** two changes write the same requirement in `detect` mode
- **THEN** both writes succeed and the project holds no lock

### Requirement: Apply on merge
Applying a change's delta on merge SHALL, in one transaction, create the next version of every item in the delta (version 1 for adds, a removed version for removals), give added decisions the next free numbers in write order, delete the delta, release the change's locks, and return one `doc.version-created` event per new version. The transaction SHALL also record these events in the store's unit, so that projectors attached to the store see them before the commit. The service SHALL publish these events after the transaction commits, and `doc.locks-changed` when the apply released locks; a refused apply MUST record and publish nothing. Applying an empty delta SHALL succeed with no versions and no `doc.version-created` events.

#### Scenario: Empty delta releases locks
- **WHEN** change A adds and then removes a glossary term and its empty delta is applied on merge
- **THEN** the apply succeeds with no versions and no `doc.version-created` events, A holds no lock, and one `doc.locks-changed` event with A's id is published

#### Scenario: Merge produces new versions
- **WHEN** a delta that changes requirement `Per-IP cap` (version 2) and adds glossary term `Cap` is applied on merge
- **THEN** the requirement has version 3, the term has version 1, the change's delta is empty, and two `doc.version-created` events are returned with those item ids and versions

#### Scenario: Decisions numbered in write order
- **WHEN** the living docs have decision 1 and a delta adds decision `B` and then decision `C` and is applied on merge
- **THEN** `B` is decision 2 and `C` is decision 3

#### Scenario: Rendering after merge equals the preview
- **WHEN** a change's docs are rendered, then its delta is applied on merge, then the living docs are rendered
- **THEN** both renderings are byte-identical

#### Scenario: Apply publishes after commit
- **WHEN** a delta that creates two versions and held a lock is applied on merge
- **THEN** two `doc.version-created` events and one `doc.locks-changed` event are published after the commit, and the returned events equal the published `doc.version-created` events

#### Scenario: Refused apply publishes nothing
- **WHEN** an apply is refused with `spec-conflict`
- **THEN** no event is published

#### Scenario: Version events reach projectors before commit
- **WHEN** a delta that creates two versions is applied on merge on a store with an attached projector
- **THEN** the projector receives the two returned `doc.version-created` events inside the merge transaction, and no `doc.locks-changed` event

#### Scenario: Failing projector rolls the merge back
- **WHEN** a projector throws while a delta is applied on merge
- **THEN** the apply rejects, no version of it exists, the delta and locks are unchanged, and no event is published

### Requirement: Refused apply
Applying a delta MUST be refused with `spec-conflict` when the delta has conflicts, and with `invalid-docs` when the docs with the delta applied fail validation. A refused apply MUST write nothing.

#### Scenario: Conflicting delta is not applied
- **WHEN** a delta has a conflict and is applied on merge
- **THEN** the apply fails with `spec-conflict` listing the conflict and no version is created

#### Scenario: Invalid delta is not applied
- **WHEN** a delta adds a requirement without a scenario and is applied on merge
- **THEN** the apply fails with `invalid-docs` and no version is created

### Requirement: Durable docs storage
The durable docs SHALL be stored in SQLite tables of module `docs`, created by migration `202612080100_docs_create_tables`; the revisions of draft deltas SHALL be stored in a table added by a later migration of the module. A SQLite repository and an in-memory repository SHALL pass the same repository contract tests. Each delta write with its locks, each apply and each discard MUST be atomic. Both repositories SHALL read the operations of every change of a project in one query.

#### Scenario: Migration applies after earlier modules
- **WHEN** a database that already ran the store, `forge` and `projects` migrations is migrated with the `docs` migrations
- **THEN** the five `docs_` tables exist and the earlier tables are unchanged

#### Scenario: Repositories behave the same
- **WHEN** the same sequence of delta writes, applies and discards runs on the SQLite repository and on the in-memory repository
- **THEN** both return the same living docs, histories, deltas and locks

#### Scenario: Failed apply rolls back
- **WHEN** the repository fails while writing the second version of an apply
- **THEN** no version of that apply exists and the delta and locks are unchanged

#### Scenario: Open ops read in one query
- **WHEN** a project has open deltas for three changes and the repository reads the project's open operations
- **THEN** the SQLite repository runs one query over `docs_delta_ops` and both repositories return the same operations in change id then `seq` order

### Requirement: Open deltas read
The service SHALL provide `openDeltas(projectId)`, returning one group per change of the project that has at least one operation in its delta, ordered by change id by code point. Each group SHALL hold the change id, the change's operations equal to `delta(changeId)`, and their item ids in the same order. Changes with an applied, discarded or empty delta, and other projects' changes, MUST be absent. The read MUST use one store query.

#### Scenario: Two open changes in one call
- **WHEN** changes A and B of one project each have a delta and `openDeltas` is read
- **THEN** it returns two groups, and each group's operations equal `delta` of that change

#### Scenario: Item ids listed
- **WHEN** change A has operations for a requirement and a glossary term
- **THEN** A's group lists those two item ids in operation order

#### Scenario: Applied or discarded change absent
- **WHEN** change A's delta is applied on merge and change B's is discarded
- **THEN** `openDeltas` returns neither group

#### Scenario: Other project excluded
- **WHEN** a change of another project has a delta
- **THEN** `openDeltas` of this project does not return it

### Requirement: Batch history read
The service SHALL provide `histories(projectId, itemIds)`, returning the versions of the listed items of the project in item id order by code point then version order, with the same content as `history` gives for each item. Ids of unknown items or of another project's items MUST be skipped, and an empty id list SHALL return an empty list. The read MUST use at most one store query, whatever the number of ids, and the SQLite and in-memory repositories SHALL pass the same contract tests for it.

#### Scenario: Several items in one read
- **WHEN** a capability and two of its requirements have versions and `histories` is read for the three ids
- **THEN** the result holds every version of the three items, each equal to its `history` entry, in item id then version order

#### Scenario: One query for many ids
- **WHEN** `histories` is read for 20 item ids on the SQLite repository
- **THEN** one query over `docs_versions` runs

#### Scenario: Foreign and unknown ids skipped
- **WHEN** `histories` is read with an id of another project's item and an id that does not exist
- **THEN** neither contributes a version and the read does not fail

#### Scenario: Empty id list
- **WHEN** `histories` is read with no id
- **THEN** it returns an empty list

### Requirement: Durable docs reference items
The module SHALL provide an item source for the references projector that handles `doc.version-created` and keeps the living items those events touch in the index, each at its item version with the creation time of that version as update time. Items SHALL have state `living` and be open, unless a requirement below says otherwise. A removed version SHALL remove the item from the index. Draft deltas MUST NOT be indexed.

#### Scenario: Second version replaces the first
- **WHEN** requirement `Per-IP cap` is indexed at version 1 and a merge changes its text
- **THEN** a reference to version 1 resolves as `changed` with version 2 and the new text

#### Scenario: Removed item leaves the index
- **WHEN** a merge removes capability `rate-limit`, which has one requirement with one scenario
- **THEN** references to the capability, the requirement and the scenario resolve as `missing`

#### Scenario: Draft is not indexed
- **WHEN** a change writes an add of requirement `Burst` and its delta is not applied
- **THEN** searching `Burst` finds no item

### Requirement: Capability and requirement reference items
A capability SHALL be indexed as kind `capability` with its item id, title its name, an empty path and text its purpose and owned paths. A requirement SHALL be indexed as kind `requirement` with its item id, title its name, path the name of its capability and text the requirement text.

#### Scenario: Merged requirement is indexed
- **WHEN** a merge adds capability `rate-limit` and its requirement `Per-IP cap` with text `The API SHALL cap requests.`
- **THEN** the index holds a `requirement` item with that item id, version 1, title `Per-IP cap`, path `rate-limit`, that text, state `living`, open

#### Scenario: Merged capability is indexed
- **WHEN** a merge adds capability `rate-limit` with purpose `Caps requests.` and path `src/limits/**`
- **THEN** the index holds a `capability` item titled `rate-limit` with an empty path, and searching `src/limits` finds it

### Requirement: Document reference items
The product, the constraints, a decision and a glossary term SHALL be indexed as kind `document` with id `<type>:<item id>` and path `<type>`, the type being `product`, `constraints`, `decision` or `term`. Titles SHALL be `Product`, `Constraints`, `<number>. <title>` and the term; texts the document's text, the decision's body and the term's definition. A decision's state SHALL be its status, and a superseded decision SHALL NOT be open.

#### Scenario: Documents are indexed by type
- **WHEN** a merge adds the product, the constraints, decision `Use SQLite` as number 1 and glossary term `Unit`
- **THEN** the index holds `document` items with ids `product:<id>`, `constraints:<id>`, `decision:<id>` and `term:<id>`, titled `Product`, `Constraints`, `1. Use SQLite` and `Unit`, each with its type as path

#### Scenario: Superseded decision is closed
- **WHEN** a merge changes decision 1 to `superseded` by a new decision
- **THEN** the item of decision 1 has state `superseded` and is not open, and the item of the new decision has state `accepted` and is open

### Requirement: Scenario reference items
Each scenario of a living requirement SHALL be indexed as kind `scenario` with the requirement's version and update time, title its name, path `<capability> › <requirement>` and text its WHEN and THEN lines. When scenarios of one requirement share a name, only the first SHALL be indexed; a scenario with a blank name SHALL NOT be indexed. A new version of a requirement SHALL remove the items of scenarios it no longer has.

#### Scenario: Scenario is indexed under its requirement
- **WHEN** a merge adds requirement `Per-IP cap` of `rate-limit` with scenario `rejects 101st request`
- **THEN** the index holds a `scenario` item titled `rejects 101st request` with path `rate-limit › Per-IP cap` and version 1, and its id gives the requirement's item id

#### Scenario: Renamed scenario leaves its old reference
- **WHEN** a merge renames scenario `rejects 101st request` to `refuses the 101st request`
- **THEN** the old reference resolves as `missing` and the index holds one scenario of the requirement, titled `refuses the 101st request`

#### Scenario: Scenarios with the same name
- **WHEN** a merge adds a requirement with two scenarios named `Over cap` with different WHEN lines
- **THEN** the index holds one `scenario` item `Over cap` with the WHEN lines of the first

#### Scenario: Blank scenario name
- **WHEN** a merge adds a requirement with one scenario with an empty name and one named `Over cap`
- **THEN** the index holds only the `scenario` item `Over cap` of that requirement

### Requirement: Scenario reference ids
The id of a scenario item SHALL be `<requirement item id>:<digest>`, the digest being the first 16 hexadecimal characters of the SHA-256 of the scenario's name in UTF-8. The requirement of a scenario reference SHALL be readable from its id alone.

#### Scenario: Long scenario name
- **WHEN** a merge adds a scenario whose name has 500 characters
- **THEN** its item is indexed under an id of at most 200 characters without whitespace

### Requirement: Capability rename updates paths
When a merge changes the name of a capability, the index SHALL hold the new name in the path of every living requirement and scenario of that capability. The rename alone SHALL NOT change their version or update time.

#### Scenario: Requirements follow the new name
- **WHEN** a merge renames capability `rate-limit`, whose requirement `Per-IP cap` is at version 2 with one scenario, to `request-limits`
- **THEN** the requirement's path is `request-limits`, the scenario's path is `request-limits › Per-IP cap`, and a reference to version 2 of either resolves as `current` with its former update time

#### Scenario: Rename and edit in one merge
- **WHEN** one merge renames capability `rate-limit` to `request-limits` and changes the text of its requirement `Per-IP cap` at version 2
- **THEN** the requirement is indexed at version 3 with the new text and path `request-limits`

### Requirement: Closing a delta inside a caller's transaction
The package SHALL export operations that apply or discard a change's delta inside a unit of work of `@livespec/store` whose database includes the docs tables, with the same rules, refusals, versions and events as "Apply on merge" and a discard. They MUST read and write only through the given unit, MUST record their events on it for the caller to publish after commit, and MUST NOT publish or open a transaction. The service's own apply and discard SHALL run the same decisions.

#### Scenario: Applied delta rolls back with the caller
- **WHEN** a caller's unit applies a delta and then throws
- **THEN** no version exists, the delta and its locks are unchanged and no event is published

#### Scenario: Committed apply publishes through the caller
- **WHEN** a caller's unit applies a delta that creates two versions and held a lock, commits and publishes the unit's events
- **THEN** two `doc.version-created` events and one `doc.locks-changed` event are published

#### Scenario: Refusal writes nothing
- **WHEN** a caller's unit applies a delta with a conflict and commits
- **THEN** the result is `spec-conflict` and the delta is unchanged

#### Scenario: Discard inside a unit
- **WHEN** a caller's unit discards a delta that held a lock and commits
- **THEN** the delta is empty, the lock is released, and one `doc.delta-changed` and one `doc.locks-changed` event are recorded on the unit

### Requirement: Draft delta revision
A change's draft delta SHALL have a revision, 0 before the first write. Every accepted write and every apply or discard of a written delta SHALL raise it by 1 in the same transaction; a refused write MUST NOT. It MUST never fall. The service SHALL read a change's draft in a project as its operations with the revision and the time of the last write, or nothing when the change has no operation in that project.

#### Scenario: Revision follows writes
- **WHEN** a change adds a term, is refused a write with `spec-locked`, and changes the term
- **THEN** its revision is 2

#### Scenario: Emptied delta
- **WHEN** a change adds a term and then removes it
- **THEN** its draft reads as nothing, and the next added term is at revision 3

#### Scenario: Existing delta after the migration
- **WHEN** a database holding a delta of change `c1` is migrated
- **THEN** the draft of `c1` is at revision 1

### Requirement: Delta writes inside a caller's transaction
The package SHALL export a delta write that runs inside a unit of work of `@livespec/store` whose database includes the docs tables, with the rules, refusals, locks and events of the service's own write. It MUST read and write only through that unit and record its events on it for the caller to publish after commit. A refusal MUST have written and recorded nothing. The service's own write SHALL run the same decisions.

#### Scenario: Write rolls back with the caller
- **WHEN** a caller's unit writes an operation that takes a lock and then throws
- **THEN** the delta, the revision and the locks are unchanged and no event is published

#### Scenario: Refused write in a unit
- **WHEN** a caller's unit makes a write refused with `spec-locked`, then an accepted one, and commits
- **THEN** the delta holds only the second operation, and the unit recorded only its events

### Requirement: Content schemas without storage
The entry `@livespec/durable-docs/content` SHALL export, for each document kind, the schema of its written content that refuses unknown keys, built from the schemas the package decodes with. It MUST NOT reach `kysely` or `@livespec/store`.

#### Scenario: Unknown key refused
- **WHEN** a glossary term with the extra key `owner` is parsed with its schema
- **THEN** parsing fails with an issue at `owner`

#### Scenario: Entry is storage-free
- **WHEN** the import graph of the entry is inspected
- **THEN** it imports nothing from `kysely` or `@livespec/store`

### Requirement: Draft reads inside a caller's transaction
The package SHALL export the read of a change's draft and of the validation issues of the docs with that change's delta applied through a caller's unit of work, reading only through it and answering as the service's own reads do.

#### Scenario: Unit sees its own write
- **WHEN** a caller's unit adds a requirement without a scenario to the delta of change `c1` and then reads the draft and the issues of `c1` through the unit
- **THEN** the draft holds the operation at the raised revision and the issues name that requirement

#### Scenario: Same answer as the service
- **WHEN** the draft and the issues of a change with a written delta are read through a unit and through the service
- **THEN** both give the same answer

### Requirement: Docs reads inside a caller's transaction
The package SHALL export the read of a project's living docs, and of those docs with a change's delta applied, through a caller's unit of work, reading only through it and answering as the service's own reads do.

#### Scenario: Unit sees its own delta
- **WHEN** a caller's unit adds a requirement to the delta of change `c1` and then reads both through the unit
- **THEN** the docs with the delta hold the requirement and the living docs do not

#### Scenario: Same docs as the service
- **WHEN** both are read through a unit and through the service for a change with a written delta
- **THEN** both give the same answer

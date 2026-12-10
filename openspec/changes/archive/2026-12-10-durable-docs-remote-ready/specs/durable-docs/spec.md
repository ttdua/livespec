## ADDED Requirements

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


## MODIFIED Requirements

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

### Requirement: Apply on merge
Applying a change's delta on merge SHALL, in one transaction, create the next version of every item in the delta (version 1 for adds, a removed version for removals), give added decisions the next free numbers in write order, delete the delta, release the change's locks, and return one `doc.version-created` event per new version. The service SHALL publish these events after the transaction commits, and `doc.locks-changed` when the apply released locks; a refused apply MUST publish nothing. Applying an empty delta SHALL succeed with no versions and no `doc.version-created` events.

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

### Requirement: Durable docs storage
The durable docs SHALL be stored in SQLite tables of module `docs`, created by migration `202612080100_docs_create_tables`. A SQLite repository and an in-memory repository SHALL pass the same repository contract tests. Each delta write with its locks, each apply and each discard MUST be atomic. Both repositories SHALL read the operations of every change of a project in one query.

#### Scenario: Migration applies after earlier modules
- **WHEN** a database that already ran the store, `forge` and `projects` migrations is migrated with the `docs` migrations
- **THEN** the four `docs_` tables exist and the earlier tables are unchanged

#### Scenario: Repositories behave the same
- **WHEN** the same sequence of delta writes, applies and discards runs on the SQLite repository and on the in-memory repository
- **THEN** both return the same living docs, histories, deltas and locks

#### Scenario: Failed apply rolls back
- **WHEN** the repository fails while writing the second version of an apply
- **THEN** no version of that apply exists and the delta and locks are unchanged

#### Scenario: Open ops read in one query
- **WHEN** a project has open deltas for three changes and the repository reads the project's open operations
- **THEN** the SQLite repository runs one query over `docs_delta_ops` and both repositories return the same operations in change id then `seq` order

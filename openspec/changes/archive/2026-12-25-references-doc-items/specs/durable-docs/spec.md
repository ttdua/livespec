## ADDED Requirements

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

## MODIFIED Requirements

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

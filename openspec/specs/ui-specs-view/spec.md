# ui-specs-view Specification

## Purpose

Defines the Specs view of the durable docs: sections per doc kind, glossary search, item dialogs with history, "being changed by" badges, live updates and its remote functions.

## Requirements

### Requirement: Specs view sections
The Specs view at `/projects/<id>/specs` SHALL replace the placeholder with the project's living durable docs in the sections `Capabilities`, `Product`, `Constraints`, `Glossary` and `Decisions`, in that order. A section with no item SHALL read "None".

#### Scenario: Sections list the living docs
- **WHEN** the user opens the Specs view of a project with capability `rate-limit`, a product, constraints, glossary terms `Cap` and `Unit`, and decisions 1 and 2
- **THEN** the view shows the sections `Capabilities`, `Product`, `Constraints`, `Glossary` and `Decisions` in that order, each listing its items

#### Scenario: Empty project
- **WHEN** a project has no living doc and its Specs view is rendered
- **THEN** every section reads "None"

### Requirement: Specs view rows
Each row SHALL show what identifies its item: a capability its name, purpose and number of requirements ("1 requirement", "<n> requirements"), in name order by code point; the product and constraints the first line of their text; a glossary term its term and definition, in term order by code point; a decision its number, title and status, and for a superseded decision the number of its successor, in number order.

#### Scenario: Capability row content
- **WHEN** capability `rate-limit` with purpose "Caps requests." has two requirements
- **THEN** its row shows `rate-limit`, "Caps requests." and "2 requirements"

#### Scenario: Decision rows show status
- **WHEN** decision 1 is superseded by decision 2 and decision 2 is accepted
- **THEN** decision 1's row reads superseded by 2 and decision 2's row reads accepted

#### Scenario: Glossary in term order
- **WHEN** glossary terms `Unit` and `Cap` exist
- **THEN** the glossary lists `Cap` then `Unit`

### Requirement: Glossary search
The Glossary section SHALL have a search box that filters the terms shown to those whose term or definition contains the typed text, ignoring case and surrounding whitespace, without a request to the server; an empty or whitespace-only text shows every term. When no term matches, the section SHALL read "No matching terms"; clearing the box SHALL show every term again.

#### Scenario: Search filters terms
- **WHEN** the user types `unit` in the glossary search box
- **THEN** the glossary shows `Unit` and not `Cap`

#### Scenario: No match
- **WHEN** the user types `zzz` in the glossary search box
- **THEN** the glossary reads "No matching terms"

#### Scenario: Search makes no request
- **WHEN** text is typed in the glossary search box
- **THEN** no remote request is made

### Requirement: Item dialogs
Every item of the Specs view SHALL open its own dialog in the dialog stack, through one registered dialog kind per doc kind: `spec-capability`, `spec-requirement`, `spec-product`, `spec-constraints`, `spec-term` and `spec-decision`. The dialog title SHALL be the capability name, the requirement name, `Product`, `Constraints`, the term, or `<number>. <title>` for a decision. An id that is not a living item of the project SHALL show the "Not found" dialog.

#### Scenario: Glossary term opens its dialog
- **WHEN** the user clicks glossary term `Cap`
- **THEN** a dialog titled `Cap` opens showing its definition

#### Scenario: Removed item is not found
- **WHEN** a spec dialog is opened for an item that is not a living item of the project
- **THEN** the "Not found" dialog naming the kind and id is shown

### Requirement: Item dialog content
The main panel SHALL show the item's content: a capability's purpose and owned paths; a requirement's text and its scenarios with their WHEN and THEN lines; the product or constraints text; a term's definition; a decision's body and status. Every text SHALL be rendered with its references as interactive reference chips, as `ui-shell-dialogs` defines.

#### Scenario: Capability opens its dialog
- **WHEN** the user clicks capability `rate-limit` in the Specs view
- **THEN** a dialog titled `rate-limit` opens showing its purpose, its owned paths and its two requirements in the `Requirements` group

#### Scenario: Constraints opens its dialog
- **WHEN** the user clicks `Constraints` in the Specs view
- **THEN** a dialog titled `Constraints` opens showing the full constraints text

#### Scenario: Requirement text shows chips
- **WHEN** the user opens a requirement whose text holds a chip of requirement `Per-IP cap`
- **THEN** the dialog shows a `Per-IP cap` chip and no `ref:` text

### Requirement: Item dialog related groups
The related panel SHALL show these groups: capability → `Requirements` in position order; requirement → `Capability`; decision → `Supersedes` and `Superseded by`; product, constraints and glossary term → no group. Opening a related row SHALL stack that item's dialog.

#### Scenario: Requirement opens from its capability
- **WHEN** the user opens capability `rate-limit` and clicks its requirement `Per-IP cap`
- **THEN** the requirement's dialog opens on top showing its text, its scenarios with their WHEN and THEN lines and `rate-limit` in the `Capability` group

#### Scenario: Decision shows its successor
- **WHEN** the user clicks decision 1 in the Specs view
- **THEN** its dialog shows status `superseded` and decision 2 in the `Superseded by` group

### Requirement: Item history
An item dialog SHALL show the item's history, loaded when the dialog opens and not with the Specs view: one entry per version, ordered by creation time newest first, ties by item id then version descending, each with the version number, the name of the change that produced it and whether the version removed the item. A change id with no known change SHALL be shown as its id.

#### Scenario: Requirement history names its changes
- **WHEN** the user opens a requirement added by change `seed-docs` and changed by change `tighten-limits`
- **THEN** its history lists version 2 by `tighten-limits` above version 1 by `seed-docs`

#### Scenario: History is not part of the list
- **WHEN** the Specs view is rendered
- **THEN** no history read is made until a dialog opens

### Requirement: Capability history includes requirements
A capability's history SHALL list the versions of the capability and of each of its living requirements in one list ordered as the item history, each requirement entry naming its requirement.

#### Scenario: Capability history includes its requirements
- **WHEN** a capability was added by one change and one of its requirements was later changed by another change, and its dialog is opened
- **THEN** the history lists the requirement's version 2, then its version 1 and the capability's version 1, each requirement entry naming the requirement

### Requirement: Being changed badges
An item SHALL show a "Being changed by <change>" badge, naming the change, for each change that has an operation for the item in its open draft delta or holds a lock on it; the product and constraints locks badge the product and constraints item. An item that a delta adds and that is not living yet SHALL show no row and no badge of its own.

#### Scenario: Badge on the changed item
- **WHEN** the user opens capability `rate-limit` and then its requirement `Per-IP cap` while change `add-cache` has a change of `Per-IP cap` in its open delta
- **THEN** the dialog of `Per-IP cap` shows "Being changed by add-cache"

#### Scenario: Product lock badges the product
- **WHEN** change `reword-product` holds the product lock
- **THEN** the `Product` row and the product dialog show "Being changed by reword-product"

#### Scenario: No badge after the delta is gone
- **WHEN** a change's delta is discarded and its locks are released
- **THEN** no item shows a badge for that change

### Requirement: Badge naming
A change SHALL be listed at most once per item, by its name, or by its id when no change is known, in code point order, and the same badges SHALL show on the item's row and in its dialog.

#### Scenario: Two changes on one item
- **WHEN** changes `b-change` and `a-change` both have operations on glossary term `Cap` in `detect` mode
- **THEN** the `Cap` row shows "Being changed by a-change" then "Being changed by b-change", once each

### Requirement: Badges roll up to capabilities
A lock on a whole capability, or a delta operation that removes the capability or changes its name, SHALL badge the capability and every requirement of it. A capability SHALL also show the badges of its requirements and of the requirements a change's delta adds to it.

#### Scenario: Requirement change badges its capability
- **WHEN** change `add-cache` has written a change of requirement `Per-IP cap` of `rate-limit`
- **THEN** the row of `rate-limit` shows "Being changed by add-cache"

#### Scenario: Capability lock badges its requirements
- **WHEN** change `rename-limits` holds a whole-capability lock on `rate-limit`
- **THEN** `rate-limit` and each of its requirements show "Being changed by rename-limits"

#### Scenario: Pending requirement add badges its capability
- **WHEN** change `add-burst` has written an add of a new requirement to `rate-limit`
- **THEN** `rate-limit` shows "Being changed by add-burst"

### Requirement: Specs list read
The Specs view SHALL read its rows through one `query` `getSpecs(projectId)` built from one `living`, one `locks` and one `openDeltas` read of the durable docs and one read of the project's change names, with no read per item or per change. Its argument SHALL use the shell's project id schema, and an unknown or malformed project id SHALL give a 404 "Project not found".

#### Scenario: One and twenty capabilities
- **WHEN** the Specs view is rendered for a project with 1 capability and again for one with 20 capabilities, each with open deltas
- **THEN** both renderings make the same number of remote requests and the same number of durable docs and change name reads

#### Scenario: Unknown project
- **WHEN** `getSpecs` is called with an id that is not a project
- **THEN** it fails with 404 "Project not found"

### Requirement: Item dialog read
An item dialog SHALL load through the dialog item sources with a fixed number of durable docs reads, including one batch history read, whatever the number of the item's requirements or versions.

#### Scenario: Dialog cost does not grow with requirements
- **WHEN** a capability dialog opens for a capability with 1 requirement and again for one with 20 requirements
- **THEN** both openings make the same number of remote requests and the same number of durable docs reads

### Requirement: Specs view updates live
The Specs view SHALL hold one `query.live` per project, `watchSpecs(projectId)`, that yields a docs version string and yields again when a `doc.delta-changed`, `doc.locks-changed` or `doc.version-created` event of that project changes it; the view SHALL then refresh `getSpecs` without a reload or polling.

#### Scenario: New badge appears live
- **WHEN** the Specs view is open and a change writes a delta for requirement `Per-IP cap`
- **THEN** `rate-limit` shows the change's badge without a page reload

#### Scenario: Merged version appears live
- **WHEN** the Specs view is open and a change's delta that adds glossary term `Burst` is applied on merge
- **THEN** the glossary shows `Burst` without a page reload

### Requirement: Specs live stream limits
`watchSpecs` MUST NOT stream rows, MUST ignore other projects' events, MUST resolve its services from the app scope, MUST stay open while idle and MUST stop listening when the client disconnects.

#### Scenario: Other project ignored
- **WHEN** a doc event of another project is published
- **THEN** the open view's version is not read again

#### Scenario: Disconnect releases the subscription
- **WHEN** the client of a `watchSpecs` stream disconnects
- **THEN** the stream's event subscriptions are removed

### Requirement: Open dialog notices changes
An open spec item dialog SHALL show "Content changed" when its item, its related items or its badges change.

#### Scenario: Open dialog notices a new badge
- **WHEN** a requirement's dialog is open and another change starts writing that requirement
- **THEN** the dialog shows "Content changed", and Reload shows the new badge

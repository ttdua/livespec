## MODIFIED Requirements

### Requirement: Interactive references
Every dialog SHALL show each stored reference (text, widget, evidence, source, routing target) as a reference chip, never as raw reference text or chip syntax; an item stored by its id without a reference (the Shaping of a thread) shows its title and status. A chip of a kind with a registered dialog SHALL open it on top, a scenario chip the dialog of its requirement (nothing when its id names none), an issue or pull request chip the forge in a new tab, other chips nothing; chips are reachable with `Tab` and open with `Enter`. Text around chips SHALL be plain text, never HTML.

#### Scenario: Chip in a text
- **WHEN** the user opens a requirement dialog whose text holds the chip `@[cap](ref:change/c1@3)`
- **THEN** the dialog shows a chip and no `ref:` text or chip syntax

#### Scenario: Chip opens the item
- **WHEN** the user clicks a chip of requirement `Per-IP cap` in a dialog
- **THEN** the requirement's dialog opens on top

#### Scenario: Forge chip opens the forge
- **WHEN** the user clicks the chip `#12` of an issue
- **THEN** the issue's forge page opens in a new tab and the dialog stack is unchanged

#### Scenario: Markup in text is not rendered
- **WHEN** a text with a chip also holds `<b>x</b>`
- **THEN** the dialog shows the characters `<b>x</b>` and the chip

#### Scenario: Scenario chip opens its requirement
- **WHEN** a chat message holds a chip of a scenario of requirement `Per-IP cap` and the user clicks it
- **THEN** the dialog of requirement `Per-IP cap` opens on top of the chat

### Requirement: Two-panel dialog layout
Every item SHALL open in a dialog with the same layout: a breadcrumb at the top, the main panel on the left showing the item in its kind's layout, and the related panel on the right listing the items linked to it, grouped by relation. The groups of a kind are fixed and shown in the kind's order even when empty (an empty group reads "None"). Each related row SHALL show the item kind, title and current state, and SHALL be clickable only when its kind has a registered dialog; an issue or pull request opens the forge, as "Interactive references" says. An item of a spec delta SHALL show its operation (`add`, `change` or `remove`) in place of a state, and an item that has no state, such as a chat message, SHALL show none. A source that names a living spec item SHALL show the item's kind and title, a scenario source its name, and SHALL open the item's dialog, a scenario source the dialog of its requirement. A source that names no living spec item SHALL show its kind alone.

#### Scenario: Related groups in fixed order
- **WHEN** a dialog of a kind with groups `Spec`, `Work`, `Origin` opens for an item with no `Work` items
- **THEN** the related panel shows `Spec`, `Work`, `Origin` in that order and `Work` reads "None"

#### Scenario: Related row content
- **WHEN** a related item is listed
- **THEN** its row shows its kind, title and state

#### Scenario: Row of a kind without a dialog
- **WHEN** a related item of a kind with no registry entry is listed
- **THEN** its row shows its kind, title and state as text and cannot be activated

#### Scenario: Spec item without a living version
- **WHEN** a change whose spec delta adds the requirement `Cap` is opened
- **THEN** the row of `Cap` in `Spec delta` shows the kind `requirement`, the title and the operation `add`, and cannot be activated

#### Scenario: Living spec item as a source
- **WHEN** a Shaping whose source is the living requirement `Cap per IP` is opened
- **THEN** its row in `Sources` shows the kind `requirement` and the title `Cap per IP`, and opens the requirement's dialog

#### Scenario: Living scenario as a source
- **WHEN** a Shaping whose source is a living scenario of requirement `Cap per IP` is opened and the user clicks its row in `Sources`
- **THEN** the row shows the kind `scenario` and the scenario's name, and the dialog of requirement `Cap per IP` opens on top

#### Scenario: Source of a scenario that is gone
- **WHEN** a Shaping whose source is a scenario that its requirement no longer has is opened
- **THEN** its row in `Sources` shows `Scenario` and cannot be activated

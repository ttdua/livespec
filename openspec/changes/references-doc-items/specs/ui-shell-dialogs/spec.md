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

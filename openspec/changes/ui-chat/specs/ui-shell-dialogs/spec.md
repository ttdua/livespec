## MODIFIED Requirements

### Requirement: Dialog kinds are registered
Each item kind SHALL provide its dialog through a registry entry with the kind name, its related groups and its main panel, and its server data through an `ItemSource` bound in the composition root. A registry entry MAY also provide its own related panel, which the dialog then shows instead of the related groups (a kind whose related items depend on what its main panel shows, such as the chat). The shell MUST NOT need a change to support a new kind. A dialog for a kind with no registry entry, or an item its source does not find, SHALL show a "Not found" dialog naming the kind and id, which can be closed like any dialog.

#### Scenario: Unknown kind
- **WHEN** the URL names a dialog of a kind that has no registry entry
- **THEN** a "Not found" dialog naming that kind and id is shown

#### Scenario: Missing item
- **WHEN** a registered kind's source returns no item for the id
- **THEN** a "Not found" dialog naming that kind and id is shown

#### Scenario: Development fixture kind
- **WHEN** a URL with `d=fixture:a` is opened on the development server and on the built binary
- **THEN** the development server shows the fixture dialog and the built binary shows "Not found" naming `fixture` and `a`

#### Scenario: Kind with its own related panel
- **WHEN** a registered kind provides its own related panel and its dialog opens
- **THEN** the right side of the dialog shows that panel and not the kind's related groups

## ADDED Requirements

### Requirement: Return to a dialog in the stack
The dialog stack SHALL offer "open or return" for a dialog: when it is the top dialog nothing happens; when it is lower in the stack every dialog above it closes, as a click on its crumb does; otherwise it opens on top.

#### Scenario: Return closes the dialogs above
- **WHEN** the stack is `A › B › C` and "open or return" is used for `A`
- **THEN** the stack is `A`

#### Scenario: Not in the stack opens on top
- **WHEN** the stack is `A › B` and "open or return" is used for `C`
- **THEN** the stack is `A › B › C`

### Requirement: Dialog actions
The dialog header SHALL show the actions registered for dialogs, after the breadcrumb, for every dialog of a project page. The chat registers `Chat`. On a page without a project, project actions SHALL be hidden.

#### Scenario: Chat action in a dialog header
- **WHEN** the user opens a spec requirement dialog on a project page
- **THEN** its header shows the `Chat` action

### Requirement: Interactive references
Every dialog SHALL show each stored reference (text, widget, evidence, source, routing target) as a reference chip, never as raw reference text or chip syntax; an item without a reference kind (a Shaping, for now) shows its title and status. A chip of a kind with a registered dialog SHALL open it on top, an issue or pull request chip the forge in a new tab, other chips nothing; chips are reachable with `Tab` and open with `Enter`. Text around chips SHALL be plain text, never HTML.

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

### Requirement: Reference chip content
A livespec reference chip SHALL show the item's kind, its current title and its current state, and the item's path on hover and keyboard focus. It SHALL say `changed` when the indexed version differs from the referenced one, and `not found` with its stored label when the item is not in the reference index.

#### Scenario: Chip shows title and state
- **WHEN** a dialog shows the chip `@[cap](ref:change/c1@3)` and change `c1` is now `per-ip-cap` in `build` at version 5
- **THEN** the chip shows `per-ip-cap` with state `build` and `changed`

#### Scenario: Item not in the index
- **WHEN** a chip's item is not in the reference index
- **THEN** the chip shows its stored label and `not found`

### Requirement: Forge reference chips
A forge reference chip SHALL show `#<number>`, `issue` or `PR`, and its current title and state when the item is among the repository's open items, otherwise its stored label and `not open`. Its link SHALL be built from the project's repository and the number, never from message text, and SHALL open with `rel="noopener noreferrer"`. When the forge cannot be read, the chip SHALL show its stored label and keep its link.

#### Scenario: Open pull request chip
- **WHEN** a dialog shows the chip of pull request 30, which is open with title `Add Retry-After header`
- **THEN** the chip shows `#30`, `PR`, `Add Retry-After header` and `open`

#### Scenario: Closed issue chip
- **WHEN** a dialog shows the chip of issue 7 with stored label `#7 Old bug`, and issue 7 is closed
- **THEN** the chip shows `#7 Old bug` and `not open`

#### Scenario: Forge unreachable
- **WHEN** the project's forge cannot be read and a dialog shows the chip of issue 12
- **THEN** the chip shows its stored label and links to issue 12 of the project's repository

### Requirement: Forge chip without a link
A forge chip without a link SHALL show its stored label on hover and keyboard focus, as a livespec chip shows its path.

#### Scenario: Unresolved forge chip label on focus
- **WHEN** a dialog shows a forge chip that has no link and the user moves keyboard focus to it
- **THEN** its stored label is shown next to the chip

### Requirement: References resolve in one batch
The chips of one dialog render SHALL be resolved through the shared reference functions `resolveRef` and `resolveForgeItem` of `features/references/remote/` (`query.batch`), in at most one reference batch with one `resolveMany` call and one forge batch with one open items list per project, whatever their number.

#### Scenario: Chips resolve in one batch
- **WHEN** a dialog text holds 1 chip, and another holds 25 chips of 3 kinds
- **THEN** each render makes one reference resolution request with one `resolveMany` call

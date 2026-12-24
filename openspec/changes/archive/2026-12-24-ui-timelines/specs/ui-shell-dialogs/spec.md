## MODIFIED Requirements

### Requirement: Two-panel dialog layout
Every item SHALL open in a dialog with the same layout: a breadcrumb at the top, the main panel on the left showing the item in its kind's layout, and the related panel on the right listing the items linked to it, grouped by relation. The groups of a kind are fixed and shown in the kind's order even when empty (an empty group reads "None"). Each related row SHALL show the item kind, title and current state, and SHALL be clickable only when its kind has a registered dialog; an issue or pull request opens the forge, as "Interactive references" says. An item of a spec delta SHALL show its operation (`add`, `change` or `remove`) in place of a state, and an item that has no state, such as a chat message, SHALL show none. A source that names no living spec item SHALL show its kind alone; a scenario source always does, because living scenarios have no id.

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

### Requirement: Dialog kinds are registered
Each item kind SHALL provide its dialog through a registry entry with the kind name, its related groups and its main panel, and its server data through an `ItemSource` bound in the composition root. A registry entry MAY also provide its own related panel, which the dialog then shows instead of the related groups (a kind whose related items depend on what its main panel shows, such as the chat). A registry entry MAY declare that its kind follows live data: its dialog then reloads its item by itself when the item changes, and its panels are told each new live version. An `ItemSource` MAY give an item's version without loading the item, and the dialog stack's live stream SHALL then use it. The shell MUST NOT need a change to support a new kind. A dialog for a kind with no registry entry, or an item its source does not find, SHALL show a "Not found" dialog naming the kind and id, which can be closed like any dialog.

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

#### Scenario: Live kind reloads by itself
- **WHEN** a dialog of a kind that follows live data is open and its item gets a new version on the server
- **THEN** the dialog shows the new item without a user action and without "Content changed", over the dialog stack's stream

#### Scenario: Version read without loading
- **WHEN** a stack holds a dialog whose source gives versions and one of its events arrives
- **THEN** the stream yields the new version and the source's `load` is not called by the stream

### Requirement: Content changed banner
A dialog whose item changes while it is open SHALL, unless its kind follows live data, show "Content changed" with a Reload action, and SHALL tell its main panel that its content is stale so a request dialog can disable its answer buttons. Reload SHALL fetch the item again and remove the banner.

#### Scenario: Banner on change
- **WHEN** an open dialog's item gets a new version on the server
- **THEN** the dialog shows "Content changed" and a Reload action, and its main panel is told the content is stale

#### Scenario: Item removed while open
- **WHEN** an open dialog's item is removed on the server, the dialog shows "Content changed", and the user clicks Reload
- **THEN** the dialog becomes the "Not found" dialog for that kind and id

#### Scenario: Reload clears the banner
- **WHEN** the user clicks Reload
- **THEN** the dialog shows the new content and the banner is gone

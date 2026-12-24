## ADDED Requirements

### Requirement: Board rows open dialogs
A row SHALL open its item's dialog over the board: `change:<change id>` over the Changes view and `shaping:<shaping id>` over the Shapings view. It SHALL be a link to that view with the dialog in the URL, so it can be opened in a new tab.

#### Scenario: Row opens the change dialog
- **WHEN** the user clicks the row of change `auth-refresh`
- **THEN** its dialog opens over the board and the URL has `d=change:<id of auth-refresh>`

#### Scenario: Row opens the Shaping dialog
- **WHEN** the user clicks the row of Shaping `Rate limits` in the Shapings view
- **THEN** its dialog opens over the Shapings view and the URL has `d=shaping:<id of Rate limits>`

## REMOVED Requirements

### Requirement: Board row links

**Reason**: Changes and Shapings are dialogs now, so a row no longer opens a page.

**Migration**: "Board rows open dialogs" replaces it. The old page URLs lead to the dialog (`ui-timelines` › Timeline page links).

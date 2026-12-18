## MODIFIED Requirements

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

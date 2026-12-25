## ADDED Requirements

### Requirement: Spec items in the composer
The `@` picker SHALL offer the project's living capabilities, requirements, scenarios and documents.

#### Scenario: Choose a requirement
- **WHEN** the user types `@req:per-ip` and chooses requirement `Per-IP cap`, whose path is `rate-limit`
- **THEN** the composer shows a `Per-IP cap` chip in place of the typed text

#### Scenario: Choose a scenario
- **WHEN** the user types `@sc:per-ip` in a project whose requirement `Per-IP cap` has scenario `Per-IP cap holds`
- **THEN** the picker lists only that scenario, with path `rate-limit › Per-IP cap`, and choosing it puts its chip in the composer

## MODIFIED Requirements

### Requirement: Composer prefilled from the dialog below
When the chat opens on top of a dialog whose item maps to a reference and the composer is empty, the composer SHALL hold one `@` chip of that item followed by a space. A chip of a spec item SHALL reference the item version the dialog shows. A prefilled chip MUST NOT be saved as the draft until the user edits the composer, so opening the chat later over another dialog prefills that dialog's item instead. Returning to a chat already in the stack SHALL NOT prefill.

#### Scenario: Prefilled chip
- **WHEN** the user opens the chat from the dialog of requirement `Per-IP cap` with an empty draft
- **THEN** the composer holds a `Per-IP cap` chip and the cursor after it

#### Scenario: Draft is kept
- **WHEN** the user has typed `cover the CLI` in the composer, closes the chat, opens a requirement dialog and opens the chat from it
- **THEN** the composer holds `cover the CLI` and no chip was added

#### Scenario: Untouched prefill is replaced
- **WHEN** the user opens the chat from requirement `Per-IP cap`, closes it without typing, and opens the chat from requirement `Retry-After`
- **THEN** the composer holds only a `Retry-After` chip

#### Scenario: Prefilled spec chip is current
- **WHEN** the user opens the chat from the dialog of requirement `Per-IP cap`, which is at version 2, and sends the message
- **THEN** the message's `Per-IP cap` chip shows state `living` and does not say `changed`

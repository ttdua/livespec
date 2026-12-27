## MODIFIED Requirements

### Requirement: Composer prefilled from the dialog below
When the chat opens on top of a dialog whose item maps to a reference and the composer is empty, the composer SHALL hold one `@` chip of that item followed by a space. A chip of a spec item, a change, a Shaping or a request SHALL reference the item version the dialog shows. A prefilled chip MUST NOT be saved as the draft until the user edits the composer, so opening the chat later over another dialog prefills that dialog's item instead. Returning to a chat already in the stack SHALL NOT prefill.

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

#### Scenario: Prefilled Shaping chip is current
- **WHEN** the user opens the chat from the dialog of open Shaping `Rate limits`, which has a recorded finding, and sends the message
- **THEN** until it is routed, the message's `Rate limits` chip shows state `active` and does not say `changed`

#### Scenario: Prefilled change chip is current
- **WHEN** the user opens the chat from the dialog of change `per-ip-cap`, which moved on to phase `define`, and sends the message
- **THEN** until it is routed, the message's `per-ip-cap` chip shows state `phase define` and does not say `changed`

#### Scenario: Prefilled request chip is current
- **WHEN** the user opens the chat from the dialog of an answered question and sends the message
- **THEN** the message's chip of the question shows state `answered` and does not say `changed`

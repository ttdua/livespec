## ADDED Requirements

### Requirement: Define gate that cannot be approved
When the approval of a Define gate is refused with `gate-conditions-unmet`, the dialog SHALL say that the spec cannot be approved as it is and that changes can be requested, keep the input, and leave the gate open. It MUST NOT show item ids.

#### Scenario: Approval of an incomplete spec
- **WHEN** the refusal `gate-conditions-unmet` of an approval is shown
- **THEN** the message is `The spec cannot be approved as it is. Request changes to have it fixed.`

## MODIFIED Requirements

### Requirement: Changed content blocks the answer
While an open dialog shows a request that can be answered, a change of the request, of an item its content version counts or of its gate's findings SHALL show "Content changed" at once and disable the answer until the user reloads. An answer, withdrawal or Request changes made elsewhere SHALL count as such a change; the user's own answer or message MUST NOT raise the banner.

#### Scenario: Evidence changes while open
- **WHEN** a question citing `Per-IP cap` is open with an option chosen, and the requirement gets a new version
- **THEN** "Content changed" is shown, the chip says `changed`, the submit is disabled, and after Reload the banner is gone, the option is still chosen and the submit works

#### Scenario: Answered in another tab
- **WHEN** a question is open in two tabs and is answered in one
- **THEN** the other shows "Content changed" with the submit disabled, and after Reload it shows the answer

#### Scenario: New finding of a gate
- **WHEN** the version of an open Define gate is read before and after its spec review gets an open finding
- **THEN** the two versions differ

#### Scenario: Own answer raises no banner
- **WHEN** a question is answered in its dialog
- **THEN** the dialog shows the answer without "Content changed"

#### Scenario: Draft of a gate changes
- **WHEN** the live version of an open Define gate is watched, and its change document and then its spec delta are edited
- **THEN** the watch reports a new version after each edit

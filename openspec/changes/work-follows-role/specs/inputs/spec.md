## MODIFIED Requirements

### Requirement: Unread Inputs move to a replacement session
Transferring from one session to its replacement SHALL move every Input of the old session that is `queued` or `delivered` to the new session in state `queued`, in one transaction, recording a `transferred` transition and keeping earlier transitions, and SHALL return the moved input ids. The caller MAY name Inputs that stay with the old session, and MAY carry a write that runs in the same transaction with the moved Inputs; a failing write MUST move nothing. `read` and `acknowledged` Inputs MUST stay with the old session. Delivery to the replacement MUST hand each moved Input once. Transferring a session onto itself MUST be refused with `same-session`.

#### Scenario: Unread Inputs reach the replacement session
- **WHEN** session `s-1` has a read Input, a delivered-but-unread Input and a queued Input, it is replaced by `s-2`, and delivery runs for `s-2` with waking allowed
- **THEN** `s-2` receives the delivered-but-unread Input and the queued Input once each, in their original order, the read Input stays with `s-1`, and the moved delivered Input's history keeps its `delivered` transition followed by `transferred`

#### Scenario: Restart keeps the queue
- **WHEN** Inputs are queued, the store is closed and reopened by new services, and the session is replaced by a new one
- **THEN** the replacement receives every unread Input once

#### Scenario: Transfer onto the same session is refused
- **WHEN** session `s-1` is transferred onto `s-1`
- **THEN** the result is `same-session` and nothing moves

#### Scenario: Named Inputs stay
- **WHEN** `s-1` holds queued Inputs A and B and is transferred to `s-2` with A named to stay
- **THEN** `s-2` holds B, and A is still `queued` for `s-1`

#### Scenario: Failing write moves nothing
- **WHEN** a transfer carries a write that throws
- **THEN** every Input is still with the old session and no event is published

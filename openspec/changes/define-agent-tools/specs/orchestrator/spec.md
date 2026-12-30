## ADDED Requirements

### Requirement: Hand-back from a named change
A hand-back MAY name the change it comes from. The service SHALL then compare it with the message's current routing while it holds the message, and MUST refuse with `not-attached` a message attached to another change, changing nothing. The package SHALL export the function that reads the message id from the key of an Input that forwarding enqueued.

#### Scenario: Hand-back from another change
- **WHEN** `msg-4`, routed `attach` to `c2`, is handed back from `c1` and then from `c2`
- **THEN** the first result is `not-attached` and the second succeeds

#### Scenario: Message id of an Input key
- **WHEN** the message id is read from `chat:p1:msg-4:2:c1` for project `p1` and change `c1`, and from `change:c1:context`
- **THEN** it is `msg-4`, and nothing

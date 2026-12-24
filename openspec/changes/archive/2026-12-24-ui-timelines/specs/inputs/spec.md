## ADDED Requirements

### Requirement: Delivery can be stopped between Inputs
A delivery MAY carry a check that the service SHALL ask, with the Input, before it hands each Input. When the check answers no, the delivery SHALL end without an error, and that Input and every later one MUST stay `queued`.

#### Scenario: Check stops the batch
- **WHEN** two `signal`s are queued for a running session and a delivery runs whose check answers yes and then no
- **THEN** the first is `delivered`, the second stays `queued`, and the report names the first only

### Requirement: Writes stored with an Input
Enqueueing MAY carry a write of the caller. The service SHALL run it in the transaction that stores a new Input, before `input.queued` is published, and a failing write MUST store neither. A repeated idempotency key MUST NOT run it.

#### Scenario: Caller's write commits with the Input
- **WHEN** an Input is enqueued with a write, then again with the same key, and another Input with a write that throws
- **THEN** the first write is stored with its Input once, and the last enqueue stores nothing and publishes no event

## ADDED Requirements

### Requirement: pi-acp telemetry needs a working scrubber
pi-acp SHALL compile its scrubbing rules before it creates a Sentry client and MUST NOT create a client without them. A rule that does not compile MUST turn telemetry off with one line on stderr, and MUST NOT panic or stop the adapter from serving ACP.

#### Scenario: Broken scrubbing rule
- **WHEN** the telemetry start-up step receives a DSN and a scrubbing rule that does not compile
- **THEN** it returns a one-line error and creates no Sentry client

#### Scenario: Shipped rules compile
- **WHEN** the Rust scrubber is built from the shipped rules
- **THEN** it is created without an error and passes the shared vectors file

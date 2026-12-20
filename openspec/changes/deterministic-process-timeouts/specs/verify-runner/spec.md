## MODIFIED Requirements

### Requirement: Verify process termination
On timeout or cancellation, the adapter MUST terminate the command's whole process group. It MUST resolve even when a descendant keeps the output pipes open. The adapter SHALL arm the command's timeout through the `Timers` port, the runtime's timers unless it is given others.

#### Scenario: Descendants are stopped on timeout
- **WHEN** a command starts a background `sleep` that keeps the output open and records its process id, and the timeout expires after that id is recorded
- **THEN** the outcome is `cannot-run` with reason `timeout`, it resolves within one second of the timeout expiring, and no process of that group is left running

#### Scenario: A process ignoring TERM is stopped on timeout
- **WHEN** a command and its background child both ignore `TERM` and record their process ids, and the timeout expires after both ids are recorded
- **THEN** the outcome is `cannot-run` with reason `timeout`, and neither recorded process is left running

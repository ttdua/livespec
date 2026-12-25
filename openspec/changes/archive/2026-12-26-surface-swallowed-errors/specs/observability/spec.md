## ADDED Requirements

### Requirement: A failed capture keeps the error log
When capturing an unexpected server error in telemetry fails, the error SHALL still be logged as without the failure, and the failed capture SHALL be logged as a warning. No failure while reporting an error SHALL reach the request.

#### Scenario: Capture fails
- **WHEN** a remote function throws and the telemetry capture throws too
- **THEN** the log holds the `unexpected server error` entry and one warning about the failed capture, and the reporting returns normally

#### Scenario: Logger fails while an error is reported
- **WHEN** a remote function throws and the logger throws on every entry
- **THEN** the reporting returns normally

## MODIFIED Requirements

### Requirement: Daemon log forwarding
With a DSN, the bound `Logger` SHALL write every entry to the local file sink as before and, when `telemetry.logs` is true, also send it as a Sentry log at the same level with scrubbed fields. Forwarding failures MUST NOT reach the caller. When forwarding starts to fail, one warning SHALL be written to the local file only; further failures SHALL NOT be written until an entry was forwarded again.

#### Scenario: Logs go to both sinks
- **WHEN** a `warn` entry is logged with `telemetry.logs` true
- **THEN** the entry is in `<data dir>/logs/livespec.log` and the SDK fake received a `warn` log with the same message

#### Scenario: Log forwarding off
- **WHEN** an entry is logged with `telemetry.logs` false
- **THEN** it is written to the file and no Sentry log is sent

#### Scenario: Forwarding failure is swallowed
- **WHEN** the SDK fake throws on every log call
- **THEN** logging returns normally, the file receives every entry, and it holds one warning about the failed forwarding however many entries failed

#### Scenario: Forwarding fails again after it recovered
- **WHEN** forwarding fails, then works for one entry, then fails again
- **THEN** the file holds two warnings about failed forwarding

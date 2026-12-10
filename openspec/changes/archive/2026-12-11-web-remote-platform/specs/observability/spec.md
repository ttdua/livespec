## ADDED Requirements

### Requirement: Remote call spans
With a DSN, every remote function call served by the web application SHALL run in a span named `remote:<file>/<name>`, where `<file>` is the remote file's path under `apps/web` and `<name>` the exported function, instead of the opaque `/_app/remote/<hash>` path. The span SHALL share the trace of the request's `http.server` span and record the response status. The span name and attributes MUST NOT contain the call's argument or the query string. When the function cannot be identified, the span SHALL keep the request span's name and no `remote:` span is created. The `http.server` request span stays as `HTTP request spans` defines.

#### Scenario: Call is named by its function
- **WHEN** the remote function `getGreeting` of `src/routes/greeting.remote.ts` is called with telemetry on
- **THEN** the SDK fake holds a span named `remote:src/routes/greeting.remote.ts/getGreeting` in the request's trace

#### Scenario: Failing call records its status
- **WHEN** a remote function fails with status 500
- **THEN** its span records status 500 and an error status

#### Scenario: Unidentified call keeps the request name
- **WHEN** a remote call cannot be mapped to a file and function
- **THEN** only the `http.server` span named by the request exists for it

#### Scenario: Argument never recorded
- **WHEN** a remote function is called with the argument `SECRET`
- **THEN** no span name, attribute or event recorded by the SDK fake contains `SECRET`

#### Scenario: Telemetry off adds nothing
- **WHEN** a remote function is called without a DSN
- **THEN** no span is created and the call behaves as before

### Requirement: Live stream spans
With a DSN, every remote live stream, a response with `content-type: text/event-stream` to a remote call, SHALL have its own span, named like its remote call, that starts when the stream is returned and ends when the stream ends: on normal completion, on error, or when the client cancels it. The request's `http.server` span MUST still end when the response is returned. A stream span ended by a client cancel MUST NOT be marked as an error. A stream failure SHALL mark the stream span with an error status and be captured once as an error event in the same trace.

#### Scenario: Span ends when the stream ends
- **WHEN** a live stream is opened, yields two values and completes
- **THEN** its span ends after the second value, and the `http.server` span ended before the first value

#### Scenario: Span ends on client cancel
- **WHEN** the client cancels an open live stream
- **THEN** the stream span ends with an `ok` status

#### Scenario: Stream error ends the span with an error
- **WHEN** the live generator throws
- **THEN** the stream span ends with an error status

### Requirement: Validation failures are logged without values
When a remote function rejects its argument with a validation error, the web application SHALL write one `debug` log line `remote validation failed` through the `Logger` port with the call's `<file>/<name>` (the route id when the call cannot be identified) and the field paths of the issues. The line MUST NOT contain argument values or issue messages. The failure SHALL NOT be captured as an error and the response SHALL be unchanged. A failure to log MUST NOT change the response.

#### Scenario: Validation failure leaves a debug line
- **WHEN** a remote function is called with an argument that fails its schema at path `name`
- **THEN** the log holds a `debug` line `remote validation failed` with the field path `name` and no value

#### Scenario: Value never logged
- **WHEN** the rejected argument contains `SECRET`
- **THEN** no log line contains `SECRET`

#### Scenario: Not an error
- **WHEN** a validation failure is reported
- **THEN** no error event is captured and no `error` log line is written

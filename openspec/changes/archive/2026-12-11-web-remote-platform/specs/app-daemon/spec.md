## ADDED Requirements

### Requirement: Live streams stay open while idle
The listener SHALL be created with an explicit `idleTimeout` of 120 seconds, so a slow response is not cut at Bun's default of 10 seconds. A response with `content-type: text/event-stream` MUST NOT be closed by the server for being idle: the server SHALL write a `: heartbeat` SSE comment after 15 seconds without any chunk, and the 15-second timer SHALL restart on every chunk. When the client closes the connection, the server SHALL abort the request's `signal` and stop writing heartbeats. The heartbeat MUST NOT alter chunks the stream already produces.

#### Scenario: Stream quiet for 20 seconds stays open
- **WHEN** a client opens a live stream through the compiled binary and receives nothing but heartbeats for 20 seconds
- **THEN** the connection is still open and at least one `: heartbeat` comment was received

#### Scenario: Closing the stream aborts the request signal
- **WHEN** the client closes a live stream
- **THEN** the request's `signal` is aborted and the server-side generator stops

#### Scenario: Slow non-stream response is not cut at 10 seconds
- **WHEN** a non-stream response takes 12 seconds to complete through the daemon's listener
- **THEN** it completes and is not reset

#### Scenario: Heartbeat stops after the stream ends
- **WHEN** a stream completes, fails or is cancelled
- **THEN** no further heartbeat is written and no timer stays pending

#### Scenario: Heartbeat timer restarts on data
- **WHEN** a stream yields a chunk 10 seconds after the previous chunk
- **THEN** no heartbeat is written before 15 seconds have passed since that chunk

#### Scenario: Chunks pass through unchanged
- **WHEN** a stream yields chunks with the wrapper in place
- **THEN** the bytes and order of those chunks equal what the source produced

#### Scenario: Non-stream response keeps no heartbeat
- **WHEN** a response is not `text/event-stream`
- **THEN** its body is returned unchanged with no heartbeat

### Requirement: Host and Origin checks apply to remote and live requests
A remote function `POST` to `/_app/remote/<id>` and a live `GET` of an event stream SHALL be refused with status 403 when `Host` is not `127.0.0.1:<port>` or `localhost:<port>` of the running server, or when `Origin` is present and is not `http://127.0.0.1:<port>` or `http://localhost:<port>`. This restates `Host and Origin checks` for these two request kinds so they are tested at the daemon boundary. The same requests with `Host: 127.0.0.1:<port>` and no `Origin` or an allowed `Origin` MUST reach the application; a live `GET` on `localhost:<port>` is redirected as `Host and Origin checks` defines. No cookie is required or checked.

#### Scenario: Remote POST with foreign Origin is refused
- **WHEN** `POST /_app/remote/<id>` carries `Origin: https://evil.example`
- **THEN** the response has status 403 and the application is not called

#### Scenario: Remote POST with foreign Host is refused
- **WHEN** `POST /_app/remote/<id>` carries `Host: evil.example:<port>`
- **THEN** the response has status 403 and the application is not called

#### Scenario: Live GET with foreign Origin or Host is refused
- **WHEN** a live `GET` carries a foreign `Origin` or a foreign `Host`
- **THEN** the response has status 403 and no stream is opened

#### Scenario: Same-origin remote POST is accepted without a cookie
- **WHEN** `POST /_app/remote/<id>` carries `Host: 127.0.0.1:<port>`, `Origin: http://127.0.0.1:<port>` and no cookie
- **THEN** the application handles it

#### Scenario: Same-origin live GET is accepted without a cookie
- **WHEN** a live `GET` carries `Host: 127.0.0.1:<port>` and no cookie
- **THEN** the application opens the stream

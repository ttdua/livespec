## REMOVED Requirements

### Requirement: Scrubbing before send

**Reason**: it filtered the browser URL token `t`, which no longer exists; replaced by *Scrubbing of secrets before send*, which drops the scenario *URL token is removed*.

**Migration**: none; every other scrubbing rule is unchanged.

## MODIFIED Requirements

### Requirement: HTTP request spans
With a DSN, every HTTP request served by the web application SHALL run in an `http.server` span named `<METHOD> <route id>` (the path when no route matched), continuing the trace from the request's `sentry-trace` and `baggage` headers when present, and recording the response status. An unexpected error raised while serving the request, including in a remote function, SHALL be captured on that span. The span MUST NOT record the query string.

#### Scenario: Remote function error is captured on the request span
- **WHEN** a remote function throws during a request that carries a `sentry-trace` header with trace id `T`
- **THEN** the SDK fake holds an error event and an `http.server` transaction, both with trace id `T`

#### Scenario: Query string never recorded
- **WHEN** a request to `/?q=SECRET` is served with telemetry on
- **THEN** no span attribute, transaction field or event recorded by the SDK fake contains `SECRET`

#### Scenario: Request without trace headers
- **WHEN** a request without trace headers is served
- **THEN** a new trace is started and its span records the response status

## ADDED Requirements

### Requirement: Scrubbing of secrets before send
Every runtime SHALL scrub events, transactions, logs and breadcrumbs before sending, with `sendDefaultPii` off. Scrubbing MUST filter cookies, authorization headers, secrets, forge tokens and environment, prompt, file and tool contents. The application has no URL token, so scrubbing SHALL NOT treat the `t` query parameter as secret. Both scrubbers SHALL pass one shared vectors file holding the exact rules.

#### Scenario: URL query parameter t is kept
- **WHEN** an event whose request URL is `http://127.0.0.1:4317/path?t=abc&x=1` is scrubbed
- **THEN** the request URL is unchanged

#### Scenario: Forge token is removed
- **WHEN** an event whose exception message contains `ghp_` followed by 36 characters and whose extra holds `{ forgeToken: "x" }` is scrubbed
- **THEN** neither value appears in the result

#### Scenario: Cookies and authorization are removed
- **WHEN** an event whose request headers hold `cookie: session=SECRET` and `authorization: Bearer SECRET` is scrubbed
- **THEN** no string in the result contains `SECRET`

#### Scenario: Prompt and file contents are removed
- **WHEN** a log whose attributes hold `prompt`, `content` and `env` values is scrubbed
- **THEN** those values are `[Filtered]` and the log message is kept

#### Scenario: Shared vectors
- **WHEN** the TypeScript and the Rust scrubber tests run over the shared vectors file, which covers a kept `t` parameter, cookies, authorization, secret keys, forge tokens and content keys
- **THEN** both produce the expected output for every vector

# observability Specification

## Purpose

Defines DSN-gated telemetry for the livespec workbench: errors, traces, logs and performance data from the daemon, the browser and pi-acp go to a Sentry-protocol server such as a self-hosted Rustrak only when `telemetry.dsn` is set, with one shared DSN whose settings reach pi-acp through its spawn environment; release, environment and `service` tags; spans for HTTP requests, outbox effects and pi-acp turns and tool calls; trace propagation from the browser to the daemon and through ACP `_meta` to pi-acp; scrubbing of cookies, authorization headers, forge tokens, secrets and prompt, file and environment contents before send, with one vectors file shared by the TypeScript and Rust scrubbers; and a documented smoke check against a local Rustrak.

## Requirements

### Requirement: Telemetry is off without a DSN
The system SHALL send telemetry only when `telemetry.dsn` is set in the app config. Without a DSN, the daemon MUST NOT load or initialise a Sentry SDK, the served page MUST NOT carry telemetry settings, the browser MUST NOT start a Sentry SDK, the pi-acp spawn environment MUST carry no telemetry settings, and no telemetry network call MUST be made by any of the three runtimes.

#### Scenario: Daemon without a DSN
- **WHEN** the composition root builds the container from an `AppConfig` without `telemetry.dsn`
- **THEN** no Sentry SDK module is evaluated and the bound `Tracer` is the no-op tracer

#### Scenario: Page without a DSN
- **WHEN** a page is rendered while telemetry is off
- **THEN** the HTML contains no `livespec-telemetry` element and no `sentry-trace` meta tag, and the client `init` hook starts no SDK

#### Scenario: pi-acp without a DSN
- **WHEN** pi-acp starts with no `PI_ACP_SENTRY_DSN` in its environment
- **THEN** no Sentry client is created and a turn sends nothing to any endpoint

### Requirement: One shared DSN for every runtime
The daemon, the browser and pi-acp SHALL all use the one `telemetry` section of the app config (DSN, environment, release, sample rate, logs). pi-acp MUST NOT have telemetry settings of its own: the daemon SHALL pass them in the adapter's environment at spawn as `PI_ACP_SENTRY_*` variables, the release only when set.

#### Scenario: Spawn environment from the app config
- **WHEN** the pi-acp spawn environment is built from telemetry settings with DSN `http://k@127.0.0.1:18080/1`, environment `dev`, sample rate 0.5 and logs on
- **THEN** it holds `PI_ACP_SENTRY_DSN=http://k@127.0.0.1:18080/1`, `PI_ACP_SENTRY_ENVIRONMENT=dev`, `PI_ACP_SENTRY_TRACES_SAMPLE_RATE=0.5` and `PI_ACP_SENTRY_LOGS=true`, and no `PI_ACP_SENTRY_RELEASE`

#### Scenario: Spawn environment with release and logs off
- **WHEN** the pi-acp spawn environment is built from telemetry settings with a DSN, release `0.3.0` and logs off
- **THEN** it holds `PI_ACP_SENTRY_RELEASE=0.3.0` and `PI_ACP_SENTRY_LOGS=false`

### Requirement: Release, environment and service tags
Every event, transaction and log SHALL carry the configured `environment`, the `release` when set, and a `service` tag of `daemon`, `browser` or `pi-acp`.

#### Scenario: Service tags
- **WHEN** the daemon and browser SDK init options are built from settings with environment `dev`, and pi-acp's client options are built from the matching `PI_ACP_SENTRY_*` environment
- **THEN** the three carry `service` tags `daemon`, `browser` and `pi-acp` and environment `dev`

#### Scenario: Release only when set
- **WHEN** the SDK init options are built once with release `0.3.0` and once without a release
- **THEN** the first carries release `0.3.0` and the second carries no release

### Requirement: pi-acp telemetry settings stay out of pi
pi-acp SHALL remove every `PI_ACP_SENTRY_*` variable from the environment of the `pi` processes it spawns. An invalid telemetry value MUST turn telemetry off with one line on stderr and MUST NOT stop the adapter from serving ACP.

#### Scenario: pi does not see the DSN
- **WHEN** pi-acp, started with `PI_ACP_SENTRY_DSN` set, opens a session
- **THEN** the fake pi records an environment without any `PI_ACP_SENTRY_*` key

#### Scenario: Invalid sample rate
- **WHEN** pi-acp starts with `PI_ACP_SENTRY_DSN` set and `PI_ACP_SENTRY_TRACES_SAMPLE_RATE=2`
- **THEN** it writes one line naming the variable to stderr, creates no Sentry client and still answers `initialize`

### Requirement: Daemon tracer
With a DSN, the daemon SHALL bind a `Tracer` whose spans are Sentry spans nested under the active span, carrying the given attributes and capturing errors passed to `recordError`. `fn`'s result and errors MUST reach the caller unchanged, as the `Tracer` port requires.

#### Scenario: Span nesting and attributes
- **WHEN** code calls `tracer.span("outer", () => tracer.span("inner", fn, { a: 1 }))` with a recording SDK fake
- **THEN** `inner` is recorded as a child of `outer` with attribute `a` = 1

#### Scenario: Errors pass through a Sentry span
- **WHEN** `fn` rejects with `E` inside a Sentry span
- **THEN** `span` rejects with `E` and the span is recorded with an error status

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

### Requirement: Browser telemetry
With a DSN, the server SHALL put the browser telemetry settings (`dsn`, `environment`, `release`, `tracesSampleRate`, `logs`) into the rendered page together with the request span's `sentry-trace` and `baggage`, and the browser SHALL start the Sentry SvelteKit SDK from those settings with browser tracing, so that its requests to the server continue the page's trace. The DSN MUST NOT be part of any built client asset.

#### Scenario: Page carries settings and trace
- **WHEN** a page is rendered with telemetry on
- **THEN** the HTML holds a `livespec-telemetry` JSON element with the DSN and a `sentry-trace` meta tag whose trace id equals the request span's

#### Scenario: Browser starts from the page settings
- **WHEN** the client `init` hook runs on a page that carries telemetry settings and trace meta, with a recording SDK fake
- **THEN** the SDK is initialised with the page's DSN, environment and sample rate, browser tracing and tag `service` `browser`

#### Scenario: DSN never bundled
- **WHEN** the web application is built and the client assets are searched for the configured DSN
- **THEN** the DSN is not found

#### Scenario: Browser and daemon share a trace (smoke)
- **WHEN** with a local Rustrak DSN, the page is loaded and a remote function throws
- **THEN** Rustrak shows the error with a trace id that equals the trace id of a browser transaction

### Requirement: Outbox effect spans
The effects outbox dispatcher SHALL accept an optional `Tracer` and run each handler attempt in an `outbox.effect` span with attributes `effect.id` and `effect.kind`. The payload and idempotency key MUST NOT be span attributes. Without a tracer the dispatcher SHALL behave as before.

#### Scenario: Effect attempt span
- **WHEN** a dispatcher with a recording tracer runs a due effect of kind `forge.comment` that fails once and then succeeds
- **THEN** two `outbox.effect` spans are recorded with `effect.kind` `forge.comment`, the first with the recorded error

### Requirement: Trace propagation to pi-acp
The daemon SHALL provide a trace propagator that returns the `sentry-trace` and `baggage` values of the active span, or nothing without a DSN, for the caller to place at the top level of ACP `session/prompt` `_meta`. pi-acp SHALL continue that trace for the turn as an `acp.turn` transaction, record each tool execution as an `acp.tool` child span named after the tool, and report a panic during the turn as an event under the turn's trace. A turn without trace keys SHALL start a new trace.

#### Scenario: Propagator without a DSN
- **WHEN** the propagator is asked for trace data while telemetry is off
- **THEN** it returns an empty object

#### Scenario: Turn continues the daemon trace
- **WHEN** a harness sends `session/prompt` with `_meta` `sentry-trace` of trace `T` to the real pi-acp binary configured with a DSN pointing at a fake ingest endpoint
- **THEN** the endpoint receives an `acp.turn` transaction with trace id `T` and an `acp.tool` span for each tool execution of the turn

#### Scenario: Panic under the turn trace
- **WHEN** a turn started with trace `T` panics in the adapter (test-only panic trigger)
- **THEN** the fake ingest endpoint receives a panic event whose trace id is `T`

### Requirement: Local smoke check
`AGENTS.md` SHALL document a smoke check against a local Rustrak server: where to get the DSN, how to start livespec with it, the action that raises a test error, and what to verify in Rustrak (error, transaction, log and shared trace id).

#### Scenario: Documented smoke check
- **WHEN** the repository tests run
- **THEN** `AGENTS.md` contains a Rustrak smoke check section naming `LIVESPEC_TELEMETRY_DSN`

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

### Requirement: pi-acp telemetry needs a working scrubber
pi-acp SHALL compile its scrubbing rules before it creates a Sentry client and MUST NOT create a client without them. A rule that does not compile MUST turn telemetry off with one line on stderr, and MUST NOT panic or stop the adapter from serving ACP.

#### Scenario: Broken scrubbing rule
- **WHEN** the telemetry start-up step receives a DSN and a scrubbing rule that does not compile
- **THEN** it returns a one-line error and creates no Sentry client

#### Scenario: Shipped rules compile
- **WHEN** the Rust scrubber is built from the shipped rules
- **THEN** it is created without an error and passes the shared vectors file

### Requirement: A failed capture keeps the error log
When capturing an unexpected server error in telemetry fails, the error SHALL still be logged as without the failure, and the failed capture SHALL be logged as a warning. No failure while reporting an error SHALL reach the request.

#### Scenario: Capture fails
- **WHEN** a remote function throws and the telemetry capture throws too
- **THEN** the log holds the `unexpected server error` entry and one warning about the failed capture, and the reporting returns normally

#### Scenario: Logger fails while an error is reported
- **WHEN** a remote function throws and the logger throws on every entry
- **THEN** the reporting returns normally

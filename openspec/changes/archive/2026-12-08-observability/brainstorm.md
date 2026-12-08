## Design Summary

Intent (issue ttdua/livespec#73, decision D31): errors, traces, performance data and logs from the
daemon, the browser and pi-acp reach one Sentry-protocol server (for example a self-hosted Rustrak),
and nothing leaves the machine unless `telemetry.dsn` is set. Scope, out of scope and acceptance
criteria are settled by the issue; the issue lists no open questions, so this brainstorm confirms the
design against the current code.

What exists today (merged):

- `AppConfig.telemetry` already carries `dsn`, `environment`, `release`, `tracesSampleRate` and
  `logs` (app-config). Only `@livespec/config` reads the process environment (app-config
  requirement "Only the config package reads the process environment").
- `Logger` and `Tracer` ports with no-op fakes live in `@livespec/contracts` (domain-contracts
  requirements "Logger port", "Tracer port"). The composition root binds the local file logger and
  the **no-op tracer** (composition-root requirement "Composition root").
- The request `handle` gives every request its own scope (composition-root "Request scope per HTTP
  request"); the effects outbox dispatcher exists in `@livespec/store` but nothing runs it yet.
- `pi-acp` is a standalone Rust binary that takes no runtime flags, configured by environment
  (`PI_ACP_PI_BIN`), writing only protocol frames to stdout (pi-acp "Adapter binary and stdio
  transport"). It has no logging or tracing framework yet.
- The daemon does **not** spawn pi-acp yet: the ACP client and session pool belong to a later change.

Design confirmed:

- Daemon: when a DSN is set, the composition root initialises the Sentry Bun SDK and binds a
  Sentry-backed `Tracer` and a `Logger` that writes to the local file sink and forwards to Sentry.
  Without a DSN, the wiring is exactly today's (file logger, no-op tracer) and no SDK is initialised.
- HTTP: every request runs inside a server span that continues the browser's trace; remote-function
  errors are captured on that span. Outbox effects get one span per attempt through the `Tracer` port.
- Browser: the SvelteKit client SDK starts only when the page received a DSN from the server at page
  load; the DSN never appears in the built client bundle.
- pi-acp: the Rust `sentry` crate with `sentry-tracing`, enabled only when the daemon passes a DSN at
  spawn. Trace context arrives per request in ACP `_meta` (`sentry-trace`, `baggage`), so a turn and
  any panic during it sit under the daemon span that started the turn. This change ships the daemon
  half as a helper (spawn settings and `_meta` trace fields) for the session pool to use; session
  turn and tool-call spans are wired by that later change.
- Scrubbing on every runtime before send: URL token `?t=`, cookies, forge tokens, environment values,
  prompt and file contents; default PII off.
- One shared endpoint: the daemon, the browser and pi-acp all use the single `telemetry.dsn` from the
  app config (edited later in the web settings). pi-acp has no settings of its own; it receives the
  daemon's DSN, sample rate, release and environment at spawn, so changing the setting on the web
  covers pi-acp too. Events are told apart by a `service` tag (`daemon`, `browser`, `pi-acp`).
- Release and environment tags on every event.
- A `docker compose` file runs a local Rustrak for a documented smoke check in `AGENTS.md`.

Goals: one place for errors, traces, performance and logs; a browser → daemon → pi-acp trace.
Non-goals: the DSN settings form (`ui-settings-library`), hosting Rustrak, session turn and tool-call
spans in the daemon (session pool change).
Anti-goals: any network call or SDK client without a DSN; a token, secret, prompt or file content in a
captured event; domain code importing a Sentry package. (A 10% binary size and start-time limit was
listed here at first; the user dropped it during apply, see design D11.)

## Alternatives Considered

### Alternative A: OpenTelemetry SDKs with an OTLP exporter
- **Approach**: instrument with OpenTelemetry in all three runtimes and export OTLP.
- **Pros**: vendor-neutral tracing standard.
- **Cons**: Rustrak speaks the Sentry protocol, not OTLP; error grouping, release health and
  browser error capture would need extra pieces; larger dependency set in the binary.
- **Why not chosen**: D31 settles the official Sentry SDKs and a Sentry-protocol server.

### Alternative B: Sentry SDK called directly from modules
- **Approach**: modules import Sentry and call `captureException` / `startSpan` where needed.
- **Pros**: least code up front.
- **Cons**: the domain would depend on a vendor package; tests need the SDK; the "no DSN, no
  client" guarantee is spread over every call site.
- **Why not chosen**: violates the port rule (domain never imports a Sentry package, D29–D31).

### Alternative C: Sentry adapters behind the existing ports (chosen)
- **Approach**: Sentry-backed `Logger` and `Tracer` adapters bound by the composition root only when a
  DSN is set; SDK setup confined to the composition root, the browser client hook and pi-acp's
  startup.
- **Pros**: domain untouched; fakes stay valid in tests; one switch point per runtime.
- **Cons**: port surface (`span`, `recordError`) is smaller than the SDK, so some SDK features need
  adapter-side handling.

## Agreed Approach

Alternative C, as settled by the issue and D29–D31. The two halves that depend on the future session
pool (spawning pi-acp, starting a turn) are delivered as a tested helper plus pi-acp's own receiving
side, and the cross-process acceptance criterion is proven by a harness that drives the real
`pi-acp` binary with the helper's output.

## Key Decisions

- Living spec change: composition-root requirement "Composition root" currently requires the
  no-op `Tracer`; it becomes "no-op `Tracer` without a DSN, Sentry `Tracer` with one" (MODIFIED).
  New capability `observability` holds the rest.
- pi-acp keeps "no runtime flags": its telemetry settings arrive through its environment at spawn,
  copied by the daemon from the shared app config, and they are never passed on to the `pi` child
  process. pi-acp has no separate telemetry configuration (confirmed with the user).
- Primary focus is the web workflow management side (daemon, pi-durable orchestration later);
  pi-acp joins the same traces as a secondary source.
- The daemon → pi-acp acceptance criterion is verified with a test harness (real `pi-acp` binary,
  fake pi, local fake ingest endpoint), since the session pool does not exist yet; the live Rustrak
  smoke check covers browser → daemon.
- Session turn and tool-call spans in the daemon are left to the session pool change, which uses the
  helper shipped here.

## Open Questions

None. The issue lists none; the points above follow from the merged code and the settled scope.

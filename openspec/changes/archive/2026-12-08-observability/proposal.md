## Why

Today the workbench writes logs only to local files and binds a no-op `Tracer`, so a failure in the web
workflow (remote functions, outbox effects, later the pi-durable orchestrator) or in pi-acp leaves no
trace a user can follow across the browser, the daemon and the adapter. D31 settles that errors,
traces, performance data and logs go to one Sentry-protocol server, such as a self-hosted Rustrak,
and only when a DSN is configured. The composition root (#72) and pi-acp (#37) are merged, so the
switch points exist now.

## What Changes

- New package `@livespec/telemetry`: Sentry-backed `Tracer` and forwarding `Logger` adapters for the
  daemon, request tracing for the web server, a trace propagator for pi-acp `_meta`, the spawn
  settings for pi-acp, and one event scrubber shared by the daemon and the browser.
- The composition root initialises `@sentry/bun` only when `telemetry.dsn` is set; without it the
  wiring stays exactly as today and no SDK module is loaded.
- Web server: every HTTP request runs in a server span that continues the browser trace; unexpected
  errors (remote functions included) are captured on it.
- Browser: `@sentry/sveltekit` starts only when the page carries telemetry settings from the server;
  the DSN is never part of the client bundle.
- Outbox: the effect dispatcher accepts an optional `Tracer` and puts one span around each effect attempt.
- pi-acp: the `sentry` crate with `sentry-tracing`, enabled by settings the daemon passes in the
  adapter's environment at spawn; turns continue the trace carried in ACP `_meta`
  (`sentry-trace`, `baggage`), with tool calls as child spans and panics captured.
- Scrubbing before send in every runtime: URL token `?t=`, cookies, forge tokens, secret env values,
  prompt and file contents; default PII off.
- `AGENTS.md` documents a smoke check against a local Rustrak.

**Composition root**
- From: binds the local file `Logger` and the no-op `Tracer` unconditionally.
- To: binds the no-op `Tracer` and the file `Logger` without a DSN; with a DSN, the Sentry `Tracer`
  and a `Logger` that writes the file and forwards to Sentry, plus web telemetry bindings.
- Reason: D31, one switch point for telemetry.
- Impact: non-breaking; tests wiring fakes are unchanged.

## Capabilities

### New Capabilities
- `observability`: DSN-gated telemetry for the daemon, browser and pi-acp; trace propagation across
  processes; span coverage for HTTP and outbox effects; scrubbing; release, environment and service
  tags; the local smoke check.

### Modified Capabilities
- `composition-root`: requirement "Composition root" binds telemetry adapters depending on
  `telemetry.dsn` instead of always binding the no-op `Tracer`.

## Impact

- Code: new `packages/telemetry`; `apps/web/src/lib/server/composition/`, `apps/web/src/hooks.server.ts`,
  new `apps/web/src/hooks.client.ts`, `apps/web/src/app.html`; `packages/store` outbox
  dispatcher (optional `Tracer`); `crates/pi-acp` (`main.rs`, turn handling, a new telemetry module); `AGENTS.md`.
- Dependencies (approved in the issue): `@sentry/bun`, `@sentry/sveltekit`; Rust `sentry`
  (rustls transport), `sentry-tracing`, `tracing`, `tracing-subscriber`.
- pi-acp reads new `PI_ACP_SENTRY_*` environment variables, removed from the `pi` child environment.
- Out of scope: the DSN settings form (`ui-settings-library`), hosting Rustrak, daemon spans for
  session turns and tool calls (the session pool change uses the propagator and spawn settings
  shipped here).
- No binary size or start-time budget: the issue's 10% criterion was dropped by the user. The
  compiled binary is built with `bytecode: true` (faster start); size and start time are recorded
  in `apply.md` for information.
- pi-acp turn and tool spans are specified in `observability`, not as a `pi-acp` delta: they add no
  ACP-visible behaviour.

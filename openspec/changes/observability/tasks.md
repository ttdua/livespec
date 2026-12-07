## 1. Baseline measurement and telemetry package core

Blocked by: none

- [x] 1.1 Add `scripts/measure-binary.ts` (build the binary, report size and time to the first `/_livespec/health` 200) and record the `main` baseline (commit `24ad2d0`) for later comparison
- [x] 1.2 Scaffold `packages/telemetry` (`@livespec/telemetry`, copied from `packages/sample`) with `@livespec/contracts` and `@livespec/config` dependencies, entries `.` and `./client`
- [x] 1.3 Add shared scrub vectors `packages/telemetry/src/scrub.vectors.json` and the TypeScript scrubber `scrub.ts` passing them (URL token, cookies, authorization, secret keys, forge tokens, content keys, removed request fields)
- [x] 1.4 Add `TelemetrySettings` (`settings.ts`) from `AppConfig.telemetry` and `piAcpEnv(settings)` returning the `PI_ACP_SENTRY_*` spawn environment, `{}` without a DSN

## 2. Daemon Sentry adapters

Blocked by: 1

- [x] 2.1 Define the narrow `SentryApi` interface and a recording fake for tests
- [x] 2.2 Implement the Sentry `Tracer` adapter (nesting, attributes, `recordError`, error status, pass-through of results and errors)
- [x] 2.3 Implement `createForwardingLogger(file, api, { logs })` (file always, Sentry when logs on, scrubbed fields, failures swallowed, children)
- [x] 2.4 Implement `renderPageHead` (settings JSON and trace meta), `WebTelemetry` (`traceRequest` with `continueTrace` and the page head computed inside the span, `captureError`) and the `TracePropagator`, plus `noopWebTelemetry` and `noopPropagator`
- [x] 2.5 Implement `startDaemonTelemetry(settings, { load })` (dynamic import of `@sentry/bun`, init options with scrubber hooks, `service: "daemon"` tag, no `BunServer` integration, `close()` flush)

## 3. Composition root and web server wiring

Blocked by: 2

- [x] 3.1 Add `WebTelemetryToken` and `TracePropagatorToken`; extend `AppAdapters`/`wireApp` with telemetry bound right after the store and disposed with a flush
- [x] 3.2 Gate in `composeApp`: no DSN → today's adapters and no loader call; DSN → Sentry adapters (with injectable loader for tests)
- [x] 3.3 Wrap `createHandle` in `traceRequest`, add the `%livespec.telemetry%` placeholder to `app.html` and replace it in `transformPageChunk`; add `handleError` in `hooks.server.ts`
- [x] 3.4 Add the `raiseTestError` remote command (`apps/web/src/routes/telemetry.remote.ts`) and a test against the compiled binary and a fake ingest that a remote-function error and the request transaction share the incoming trace id and carry no URL token
- [x] 3.5 Early budget spike: measure binary size and start time against the baseline; over budget or a binary that cannot load `@sentry/bun` stops the change

## 4. Browser telemetry

Blocked by: 3

- [ ] 4.1 Implement `@livespec/telemetry/client` (`readPageConfig`, `startBrowserTelemetry` with dynamic import of `@sentry/sveltekit`, `browserTracingIntegration`, scrubber hooks, `service: "browser"`)
- [ ] 4.2 Add `apps/web/src/hooks.client.ts` (`init`, `handleError`) using it
- [ ] 4.3 Add a repository test that builds the web app and asserts a configured DSN string never appears in the client assets

## 5. Outbox effect spans

Blocked by: 1

- [ ] 5.1 Add optional `tracer` to `EffectDispatcherOptions`/`EffectRunnerOptions` and run each attempt in an `outbox.effect` span with `effect.id` and `effect.kind` only
- [ ] 5.2 Tests: spans recorded per attempt with the error on the failed one; no tracer keeps existing behaviour

## 6. pi-acp telemetry

Blocked by: 1

- [ ] 6.1 Add `sentry` (no default features; `backtrace`, `contexts`, `panic`, `ureq`, `rustls`, `tracing`, `logs`), `tracing`, `tracing-subscriber` to the workspace and crate (the `tracing` feature of `sentry` provides the `sentry-tracing` layer)
- [ ] 6.2 New `telemetry.rs`: parse `PI_ACP_SENTRY_*` (invalid → one stderr line, telemetry off), `init` returning the guard held in `main`, `service: "pi-acp"` tag, `tracing` subscriber with the Sentry layer
- [ ] 6.3 Rust scrubber in `before_send`/`before_send_transaction`/`before_send_log` passing `packages/telemetry/src/scrub.vectors.json`
- [ ] 6.4 Remove every `PI_ACP_SENTRY_*` from the pi child environment in `SpawnSpec::env_overrides()`
- [ ] 6.5 New `turn_trace.rs`: continue the trace from `_meta` `sentry-trace`/`baggage` as an `acp.turn` transaction on a per-turn hub bound to the turn future; `acp.tool` child spans for tool executions
- [ ] 6.6 Integration tests with the real binary, fake pi and a local fake ingest endpoint: no DSN sends nothing; turn transaction carries trace `T` with tool spans; a test-only panic trigger yields a panic event with trace `T`; pi sees no `PI_ACP_SENTRY_*`; invalid sample rate still answers `initialize`

## 7. Smoke check, budget and docs

Blocked by: 3, 4, 5, 6

- [ ] 7.1 Document the Rustrak smoke check in `AGENTS.md` (DSN from the local `vr-rustrak` at `http://127.0.0.1:18080`, start with `LIVESPEC_TELEMETRY_DSN`, call `raiseTestError`, verify error, transaction, log and shared trace id) and extend `tests/repo/agents-md.test.ts`
- [ ] 7.2 Run the measurement script after the change, compare with the baseline (≤ 10% size and start time) and run the compiled binary once with a DSN against the fake ingest
- [ ] 7.3 Run the smoke check against `vr-rustrak` and record the result
- [ ] 7.4 `bun run check` and `cargo test -p pi-acp` / `cargo clippy` pass

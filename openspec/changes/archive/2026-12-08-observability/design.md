## Context

See `brainstorm.md` for intent, scope and the chosen approach. Facts that shape the how:

- `AppConfig.telemetry` = `{ dsn?, environment, release?, tracesSampleRate, logs }`; only
  `@livespec/config` reads the environment (repo invariant test `tests/repo/config-env.test.ts`).
- `composeApp(config)` in `apps/web/src/lib/server/composition/compose.ts` opens adapters and calls
  `wireApp(adapters)` (`wire.ts`), which binds `Store`, `Clock`, `IdGenerator`, `Logger`, `Tracer`.
  Disposal runs in reverse binding order.
- `createHandle(getApp)` (`request.ts`) opens a request scope per request; `hooks.server.ts` uses it.
  The daemon `guard` runs before SvelteKit and removes `?t=` by redirect, but the first request URL
  still carries it.
- `createEffectDispatcher` in `@livespec/store` takes a handler map; nothing runs it yet.
- pi-acp: `main.rs` builds a tokio runtime; `sessions.rs::start_prompt` parses `PromptRequest` (with
  `meta`) and spawns `Turn::run`; tool executions arrive through `translator.rs`; the pi child gets
  `SpawnSpec::env_overrides()` (`launch.rs`). Release binaries are static musl.
- A local Rustrak (`vr-rustrak`, `http://127.0.0.1:18080`, Kiri) is available for the smoke check.
  Rustrak ingests errors, transactions/spans, logs and sessions over the Sentry envelope endpoint.

## Goals / Non-Goals

**Goals:** DSN-gated telemetry in three runtimes sharing one DSN; a browser → daemon → pi-acp trace;
spans for HTTP requests, outbox effects and pi-acp turns and tool calls; scrubbing; no cost without a DSN.

**Non-Goals:** DSN settings form; hosting Rustrak or adding a compose file to the repo (the smoke
check uses an existing local Rustrak); daemon-side turn and tool-call spans (session pool change);
source map upload; profiling and session replay (Rustrak drops them).

## Decisions

### D1. New package `@livespec/telemetry` owns every Sentry touch point in TypeScript

`packages/telemetry/src/`:

- `scrub.ts`: pure, SDK-free scrubber over plain event objects (used by daemon and browser);
  `scrubLog` scrubs log attributes and applies only string patterns to the message, so the message
  (`body`) is never key-filtered.
- `settings.ts`: `TelemetrySettings` derived from `AppConfig.telemetry` plus `service`; `piAcpEnv()`.
- `daemon.ts`: `startDaemonTelemetry(settings, deps)` → `DaemonTelemetry` (tracer, log forwarder,
  request tracing, propagator, error capture, `close()`), loading `@sentry/bun` with a **dynamic
  import** passed in as `deps.load`, so tests inject a fake SDK and the no-DSN path never evaluates it.
- `tracer.ts`, `logger.ts`: adapters over a narrow `SentryApi` interface (the subset of the SDK used),
  not over the SDK module directly; tests run them against a recording fake.
- `client.ts` (browser entry `@livespec/telemetry/client`): reads the page config and starts
  `@sentry/sveltekit`, also through a dynamic import.

Why a package over files in `apps/web`: the adapters are reused by any future process entry
(orchestrator, session pool) and stay type-checked and tested by the root `tsc`/`bun test`; the
domain still sees only the `Logger`/`Tracer` ports. Alternative (files under `apps/web/src/lib/server`)
rejected: session pool code in `packages/` could not import them.

### D2. Gate: one decision in the composition root

`composeApp` calls `startDaemonTelemetry` only when `config.telemetry.dsn` is defined; otherwise it
binds `noopTracer`, the file logger and `noopWebTelemetry` exactly as today. No `Sentry.init`, no
transport, no network call happens without a DSN (tested by injecting a `load` that records calls).
The binding is placed right after the store, so it is disposed after every adapter that logs or
traces; its disposer calls `Sentry.close(2000)` to flush. When composition fails after telemetry
started, the failure path closes it too.

### D3. Daemon SDK options

`Sentry.init({ dsn, environment, release, tracesSampleRate, enableLogs: logs, sendDefaultPii: false,
initialScope: { tags: { service: "daemon" } }, beforeSend, beforeSendTransaction, beforeSendLog,
beforeBreadcrumb })`, all four hooks calling the scrubber. The SDK's `BunServer` integration is
removed: `Bun.serve` sits behind the daemon `guard` and the request span is created by our handle,
which knows the route. `release` is set only when configured (no build version exists yet; assumption).

### D4. HTTP spans and error capture in the web server

A `WebTelemetry` (token `WebTelemetryToken`, `noopWebTelemetry` without DSN) exposes:

- `traceRequest(request, routeId, fn)`: `continueTrace` from the `sentry-trace`/`baggage` request
  headers, then `startSpan({ op: "http.server", name: "<METHOD> <routeId or path>" })`; sets
  `http.response.status_code`; the URL attribute is scrubbed (no query string).
- `captureError(error, status)`: captured on the active span when status ≥ 500 or unknown.
- `enabled`: whether telemetry is on.

`traceRequest` computes the page head (D5) inside the span, before calling `resolve`, and hands it to
the handle; `transformPageChunk` only substitutes the precomputed string, because it may run after the
span's async context. The page head is rendered by its own pure unit `renderPageHead` (`page-head.ts`).

`createHandle` wraps `resolve` in `traceRequest` (its event type gains `request` and `route`, and
`resolve` receives `{ transformPageChunk }`); `hooks.server.ts` adds `handleError`, which resolves
`WebTelemetryToken` from `event.locals.scope` and calls `captureError`. SvelteKit calls `handleError`
for unexpected errors in remote functions inside `resolve`, so the error lands on the request span.

### D5. Browser: settings at page load, SDK by dynamic import

`app.html` gets a `%livespec.telemetry%` placeholder in `<head>`. The handle's `transformPageChunk`
replaces it with, when enabled, a `<script type="application/json" id="livespec-telemetry">` holding
`{ dsn, environment, release, tracesSampleRate, logs }` (JSON with `<` escaped) plus `<meta
name="sentry-trace">` and `<meta name="baggage">` from the request span; otherwise with an empty
string. `hooks.client.ts` exports `init`, which reads the script; when present it imports
`@sentry/sveltekit` and calls `Sentry.init` with `browserTracingIntegration()`, the same scrubber,
`sendDefaultPii: false` and tag `service: "browser"`; `handleError` forwards to the SDK when started.
Browser tracing adds trace headers to same-origin fetches, so remote-function calls continue the
browser trace in the daemon. The DSN never enters the bundle: it is read at runtime from the page.

### D6. Outbox spans

`EffectDispatcherOptions` gains an optional `tracer?: Tracer` (from `@livespec/contracts`, which has
no runtime dependency). Each handler attempt runs in `tracer.span("outbox.effect", fn,
{ "effect.id", "effect.kind" })`. The payload and idempotency key are never attributes (they can hold
content). Without a tracer, behaviour is unchanged.

### D7. Logger forwarding

`createForwardingLogger(file, sentryLogs)` returns a `Logger` whose entries go to the file logger and,
when `telemetry.logs` is true, to `Sentry.logger.<level>(msg, scrubbedFields)`. The level filter is
the same `log.level`; children carry fields to both. Forwarding failures are swallowed (Logger port:
never throws). Logs emitted inside a span carry its trace id (SDK behaviour).

### D8. Trace propagation daemon → pi-acp

`TracePropagator.inject()` returns `{ "sentry-trace": string, baggage: string }` for the active span
(`getTraceData()`), or `{}` without a DSN. The session pool change puts these two keys at the top of
`session/prompt` `_meta`. `piAcpEnv(settings)` returns the spawn environment (D9) or `{}` without DSN.
Both are bound by the composition root (`TracePropagatorToken`, and `piAcpEnv` is a pure function).

### D9. pi-acp telemetry

- Settings by environment, set by the daemon at spawn: `PI_ACP_SENTRY_DSN`,
  `PI_ACP_SENTRY_ENVIRONMENT`, `PI_ACP_SENTRY_RELEASE`, `PI_ACP_SENTRY_TRACES_SAMPLE_RATE`,
  `PI_ACP_SENTRY_LOGS`. No DSN → no client. An invalid value → one stderr line and telemetry off
  (the adapter must keep serving ACP). All `PI_ACP_SENTRY_*` keys are added to the pi child's
  `remove` list in `SpawnSpec::env_overrides()`.
- New module `telemetry.rs`: `init(env) -> Option<ClientInitGuard>` (held in `main` for the process
  lifetime, flushed on exit), `before_send` scrubber (same rules as D10), tag `service: "pi-acp"`,
  `tracing-subscriber` registry with `sentry_tracing::layer()` (events → breadcrumbs/logs, never stdout).
- Turns: `start_prompt` reads `_meta["sentry-trace"]`/`_meta["baggage"]`, builds
  `TransactionContext::continue_from_headers("turn", "acp.turn", ..)`, creates a per-turn `Hub`
  (`Hub::new_from_top`) with the transaction set on its scope, and spawns
  `turn.run().bind_hub(hub)`. The panic integration reports on the current hub, so a panic in the
  turn carries the turn's trace. Tool executions (`tool_execution_start`/`_end`) open and finish
  child spans `op: "acp.tool"` with the tool name only.
- Crate features: `sentry` 0.49.6 with `default-features = false` and `backtrace`, `contexts`,
  `panic`, `ureq`, `rustls`, `tracing`, `logs` (no native TLS, so the static musl build keeps
  working); the `tracing` feature provides the `sentry-tracing` layer, so no separate crate.
- Trace handling lives in its own unit `turn_trace.rs` (`TurnTrace`), not inline in
  `sessions.rs`/`turn.rs`.

### D10. Scrubbing rules (TypeScript and Rust share the list)

Applied to events, transactions, logs and breadcrumbs, walking every string and key:

- query parameter `t` in any URL-like string → `t=[Filtered]`;
- headers or keys `cookie`, `set-cookie`, `authorization`, and any key matching
  `token|secret|password|api[-_]?key|private[-_]?key|dsn` → `[Filtered]`;
- forge token shapes `gh[pousr]_[A-Za-z0-9]{20,}`, `github_pat_[A-Za-z0-9_]{20,}` and
  `(token|bearer) <value>` → `[Filtered]`;
- `request.cookies`, `request.data`, `request.env`, `request.query_string` removed;
- keys `env`, `environ`, `prompt`, `prompts`, `content`, `contents`, `text`, `diff`, `patch`, `body`,
  `args`, `arguments` → `[Filtered]` (prompt, file and tool contents; environment values).

The top-level `environment` and `release` fields are kept. The rules live in one data table per
language with the same test vectors (`packages/telemetry/src/scrub.vectors.json`, read by both test
suites), so they cannot drift.

### D11. Binary size and start time (no budget)

The SDKs are imported dynamically, so the no-DSN start path evaluates no Sentry code, but the
compiled binary still embeds `@sentry/bun` and the browser chunk. The binary is compiled with
`bytecode: true`, which cuts start time below the pre-change value. Decision (2026-12-07, user): the 10% binary size/start-time criterion from the issue was never approved by the user and is dropped; `bytecode: true` stays because it improves start time; size and start time are measured and recorded for information only.
`scripts/measure-binary.ts` reports size and the time to the first `/_livespec/health` 200.

### D12. Test error for the smoke check

A remote `command` `raiseTestError` in `apps/web/src/routes/telemetry.remote.ts` throws
`Error("livespec telemetry test")` when telemetry is on and returns `false` otherwise. The page shows
no control for it; the smoke check calls it from the browser console
(`(await import('/src/routes/telemetry.remote.ts'))` is not available in a build, so the smoke check
uses the dev server, `bun run --filter @livespec/web dev`). Reason: the acceptance criterion needs an
error thrown in a real remote function, and no product remote function can fail on demand yet.

## Risks / Trade-offs

- [`@sentry/bun` inside `bun build --compile` may not resolve dynamically imported modules] → the
  measurement task also runs the compiled binary with a DSN against the fake ingest; failure blocks
  the task and is escalated.
- [Scrubber key list filters a useful non-secret field] → acceptable; false positives cost detail,
  false negatives leak secrets.
- [`bind_hub` does not cover panics on threads outside the turn future] → only turn panics are in the
  acceptance criterion; other panics still report without a trace link.
- [Rustrak may not render a cross-service trace view] → the criterion is checked by equal `trace_id`
  on the events and transactions (fake ingest in tests, Rustrak UI or API in the smoke check).
- [`tracesSampleRate` default 1 sends every request] → local single-user app; adjustable in config.

## Migration Plan

No data migration. Without a DSN the behaviour is unchanged. Rollback: revert; config keys already exist.

## Open Questions

None.

# Observability Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`observability`, `composition-root`) and `design.md`.

**Goal:** DSN-gated Sentry telemetry for the daemon, the browser and pi-acp sharing one DSN, with a browser → daemon → pi-acp trace, HTTP/outbox/turn spans and scrubbing.

**Architecture:** A new `@livespec/telemetry` package holds every TypeScript Sentry touch point behind a narrow `SentryApi` interface, loaded by dynamic import only when `telemetry.dsn` is set; the composition root is the single switch. pi-acp gets its own `telemetry.rs` configured from `PI_ACP_SENTRY_*` env set by the daemon. Both scrubbers pass one shared vectors file.

**Tech Stack:** Bun 1.4, SvelteKit 3 (remote functions), `@sentry/bun` and `@sentry/sveltekit` 11.23.0 (exact pins), Rust `sentry` 0.49.6 (rustls, ureq, `tracing` feature for the `sentry-tracing` layer), `tracing`, `tracing-subscriber`.

## Global Constraints

- Bun only (`bun add -E`, exact versions); English code, docs and commits; TDD (failing test first).
- No shipped module outside `@livespec/config` reads `process.env`/`Bun.env`/argv (`tests/repo/config-env.test.ts`); test files and `scripts/` are not shipped (app-config spec).
- Domain packages and `@livespec/contracts` never import a Sentry package.
- Without a DSN: no Sentry module evaluated, no network call, page has no telemetry element.
- `sendDefaultPii: false` everywhere; every send hook calls the scrubber.
- No binary size/start-time budget (user decision; see design D11). `bytecode: true` stays; record measurements only.
- pi-acp: stdout carries only protocol frames; the static musl release build must keep working (no native TLS).
- Imports in `apps/web` use `#lib`, never `$lib`.

## Review Focus

- A first request carrying `?t=<token>` before the guard redirect: no token in span name, attributes or events → pinned in Task 3 ("query string never recorded").
- Sentry ingest unreachable or slow: requests and logging still succeed, shutdown flush bounded by 2000 ms → Task 2 test "close() resolves when flush times out".
- `transformPageChunk` with telemetry settings containing `</script>`: JSON must be escaped → Task 3 test "page config escapes `<`".
- pi-acp with a malformed `sentry-trace` value in `_meta`: the turn runs and starts a new trace → Task 6 test "malformed sentry-trace starts a new trace".
- Logger fields holding circular objects or `Error`s forwarded to Sentry: never throw (Logger port) → Task 2 runs `describeLoggerContract` against the forwarding logger.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `@livespec/telemetry` package | new | entries `.` (server) and `./client` (browser) | no (workspace) |
| `TelemetrySettings` | new | `Readonly<{ dsn: string; environment: string; release: string \| undefined; tracesSampleRate: number; logs: boolean }>` | no |
| `telemetrySettings(config: AppConfig): TelemetrySettings \| undefined` | new | `undefined` when `config.telemetry.dsn` is undefined | no |
| `piAcpEnv(s: TelemetrySettings \| undefined): Record<string, string>` | new | keys `PI_ACP_SENTRY_DSN`, `_ENVIRONMENT`, `_RELEASE` (only when set), `_TRACES_SAMPLE_RATE` (`String(n)`), `_LOGS` (`"true"`/`"false"`); `{}` for `undefined` | yes (pi-acp spawn contract) |
| `PI_ACP_SENTRY_*` env vars | new | as above; invalid DSN/rate/logs → stderr line `pi-acp: telemetry disabled: invalid <VAR>` and telemetry off | yes |
| ACP `session/prompt` `_meta["sentry-trace"]`, `_meta["baggage"]` | new | strings, top-level `_meta` keys | yes |
| `scrub(value: unknown): unknown`, `scrubLog(log)` | new | deep copy with rules of `scrub.vectors.json`; `FILTERED = "[Filtered]"`; `scrubLog` scrubs `attributes` and string-scrubs the message (patterns only, never key-filtered) | no |
| `scrub.vectors.json` | new | `{ "vectors": [{ "name": string, "kind": "event" \| "log", "input": unknown, "expected": unknown }] }` | no |
| `SentryApi` | new | `{ startSpan<T>(o: { name: string; op?: string; attributes?: SpanAttributes }, fn: (s: SentrySpan) => T): T; captureException(e: unknown): void; continueTrace<T>(h: { sentryTrace?: string; baggage?: string }, fn: () => T): T; getTraceData(): { "sentry-trace"?: string; baggage?: string }; log: Record<LogLevel, (msg: string, attrs?: Record<string, unknown>) => void>; close(timeoutMs: number): Promise<boolean> }`; `SentrySpan = { setAttribute(k, v): void; setStatus(s: { code: 1 \| 2; message?: string }): void }` | no |
| `createSentryTracer(api: SentryApi): Tracer` | new | | no |
| `createForwardingLogger(file: FileLogger, api: SentryApi, opts: { logs: boolean; level: LogLevel }): FileLogger` | modified (internal, Task 2) | `FileLogger` does not expose `log.level`, so the caller passes it; only entries at or above `level` are forwarded | no |
| `WebTelemetry` | new | `{ enabled: boolean; traceRequest<R>(req: { method: string; url: string; headers: Headers }, routeId: string \| null, fn: (pageHead: string) => Promise<R>, status: (r: R) => number): Promise<R>; captureError(error: unknown, status: number \| undefined): void }`; `pageHead` is computed inside the span before `fn` runs | no |
| `noopWebTelemetry: WebTelemetry` | new | `enabled: false`; `traceRequest` calls `fn("")` | no |
| `renderPageHead(s: TelemetrySettings, trace: { "sentry-trace"?: string; baggage?: string }): string` | new | `<script type="application/json" id="livespec-telemetry">` with `{ dsn, environment, release, tracesSampleRate, logs }` (`<` → `\u003c`) + `<meta name="sentry-trace">` / `<meta name="baggage">` (attribute-escaped) | no |
| `readPageConfig(doc: Document): (TelemetrySettings & { sentryTrace?: string; baggage?: string }) \| undefined` | new | | no |
| `browserHandleError(error: unknown): void` | new | forwards to `captureException` only when started | no |
| `createRecordingSentry(): SentryApi & { spans; events; logs }` | new | in `@livespec/telemetry/testing` | no |
| `startFakeIngest(): Promise<{ dsn: string; envelopes(): Envelope[]; stop(): Promise<void> }>` | new | `tests/support/fake-ingest.ts`; Bun server on 127.0.0.1:0 accepting `POST /api/<id>/envelope/`, parses newline-delimited envelope items | no |
| `TracePropagator` / `noopPropagator` | new | `{ inject(): { "sentry-trace"?: string; baggage?: string } }`; noop returns `{}` | no |
| `DaemonTelemetry` | new | `{ api: SentryApi; tracer: Tracer; web: WebTelemetry; propagator: TracePropagator; close(): Promise<void> }` | no |
| `startDaemonTelemetry(s: TelemetrySettings, deps?: { load?: () => Promise<SentryBunModule> }): Promise<DaemonTelemetry>` | new | default `load = () => import("@sentry/bun")` | no |
| `daemonInitOptions(s, scrubber)` / `browserInitOptions(s, scrubber)` | new; modified (internal, Task 3) | pure builders of the SDK init object (tags, release, environment, hooks) plus `traceLifecycle: "static"`. Reason: `@sentry/core` 11 defaults to `"stream"`, which sends spans as `span` v2 items, sends no transaction and ignores `beforeSendTransaction`, so spans would leave unscrubbed | no |
| `startBrowserTelemetry(doc: Document, deps?: { load?: () => Promise<SentrySvelteKitModule> }): Promise<boolean>` | new | reads `#livespec-telemetry` JSON; false when absent | no |
| `AppAdapters` | modified | adds `telemetry?: DaemonTelemetry` (absent → noop web/propagator, no flush); when present its `tracer` is the bound `Tracer` and `AppAdapters.tracer` is ignored | no |
| `composeApp(config, deps?)` | modified | `deps` adds `loadSentry?: () => Promise<SentryBunModule>` | no |
| `WebTelemetryToken`, `TracePropagatorToken` | new | `token<WebTelemetry>("WebTelemetry")`, `token<TracePropagator>("TracePropagator")` | no |
| `createHandle(getApp)` | modified | resolves `WebTelemetryToken` from the request scope; wraps `resolve` in `traceRequest`; `transformPageChunk` replaces `%livespec.telemetry%` with the `pageHead` passed by `traceRequest`. Internal additions (Task 3): exports `ResolveOptions`; the span status is `Response.status` (a non-`Response` result counts as 200) | no |
| `app.html` placeholder `%livespec.telemetry%` | new | inside `<head>` | no |
| `EffectDispatcherOptions.tracer?`, `EffectRunnerOptions.tracer?` | modified | `Tracer` from `@livespec/contracts`; span `outbox.effect`, attrs `effect.id`, `effect.kind` | no |
| `raiseTestError` remote command | new | `command(async () => boolean)`; throws `Error("livespec telemetry test")` when telemetry is on. Internal addition (Task 3): `hooks.server.ts` imports `routes/telemetry.remote.ts` for side effect, because SvelteKit 3 only emits a remote endpoint for `.remote` files in the server module graph and no page imports it (D12) | no |
| `scripts/measure-binary.ts` | new | `bun scripts/measure-binary.ts [--out <json>]` → `{ sizeBytes, startMs }` (median of 5 starts) | no |
| pi-acp `telemetry::parse(env: impl Fn(&str) -> Option<String>) -> Result<Option<Settings>, InvalidVar>` and `telemetry::init(settings: Settings) -> telemetry::Guard` | new; modified (internal, Task 6) | `InvalidVar` names the variable. `init` returns its own `Guard` (closes the client with a 2000 ms bound on drop) instead of `sentry::ClientInitGuard`, because it builds the client itself: the HTTP transport is wrapped in a scrubbing transport, since sentry 0.49.6 has no `before_send_transaction` hook, so transactions are scrubbed (and tagged `service`) at the transport. Defaults: environment `production`, sample rate `1`, logs `true` (match `@livespec/config`). Workspace `rust-version` 1.88 → 1.89 (sentry 0.49.6 MSRV); deps add `regex` (already in the tree via `sentry-backtrace`). Internal (Task 6 fix): options are built as `apply_defaults` then the settings re-applied (`dsn`, `environment`, `release` only from `PI_ACP_SENTRY_RELEASE`, `accept_invalid_certs = false`, `send_default_pii = false`), so `SENTRY_*`/`SSL_VERIFY` in the inherited environment have no effect; `HTTP(S)_PROXY` are honoured on purpose. TLS: rustls with the aws-lc-rs provider (ureq's `rustls` feature always compiles aws-lc; `rustls-no-provider` does not avoid it); verified with the release path `cross` 0.2.5 (GCC 9.2.0) for both musl targets | no |
| pi-acp `scrub::scrub_value(&mut serde_json::Value)`, `scrub::scrub_log(&mut sentry::protocol::Log)` | new | same rules as TypeScript | no |
| pi-acp `turn_trace::TurnTrace` | new | `TurnTrace::continue_from(meta: Option<&Map<String, Value>>) -> TurnTrace`; `hub() -> Arc<Hub>`; `tool_started(id, name)`; `tool_ended(id, failed: bool)`; `finish(status)`; `Turn` gains `trace: TurnTrace`. Internal additions (Task 6): `finish(&mut self, SpanStatus)` is idempotent and `Drop` finishes with `internal_error` (a panicking turn still sends its transaction); a panicked turn task is answered with JSON-RPC `-32603` | no |
| pi-acp `PI_ACP_TEST_PANIC_ON_PROMPT` | new | test-only (ships in the binary, inert unless set; documented in `--help` as test-only): when `1` and the prompt text is `__panic__`, the turn panics | no |
| `reportServerError(caught: ServerErrorLike): void` (`apps/web/.../composition/request.ts`) | new (Task 7 fix) | `handleError` body: captures and logs `unexpected server error` `{ status, route, message }` at `error` for unknown errors and framework errors ≥ 500, inside the request span, so the forwarding logger sends a log with the trace id; testable without kit | no |
| `sentrySvelteKit({ autoUploadSourceMaps: false, autoInstrument: false })` (`apps/web/vite.config.ts`, from `@sentry/sveltekit/vite`) | new (Task 7 fix) | official plugin: redirects the browser tracing variant to the Svelte 5/Kit 3 one (the default `$app/stores` variant throws `app_stores_removed`) and the Kit 3 `@opentelemetry/api` re-export; `@sentry/sveltekit` is now an exact apps/web devDependency and `@opentelemetry/api` was removed | no |

---

## Task 1: Baseline and telemetry package core — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `scripts/measure-binary.ts`, `packages/telemetry/package.json`, `packages/telemetry/src/{index.ts,client.ts,scrub.ts,scrub.test.ts,scrub.vectors.json,settings.ts,settings.test.ts}`
- Modify: root `package.json` (devDependency `@livespec/telemetry`), `bun.lock`
- Test: `packages/telemetry/src/scrub.test.ts`, `packages/telemetry/src/settings.test.ts`

**Interfaces:** Produces `TelemetrySettings`, `telemetrySettings`, `piAcpEnv`, `scrub`, `FILTERED`, `scrub.vectors.json`.

- [ ] **Step 1:** Write `scripts/measure-binary.ts` (build via `bun run build`, `stat` the binary, start it 5× with a temp `LIVESPEC_DATA_DIR`, `--no-open`, port 0, time to `/_livespec/health` 200, kill); run it before any product code change (worktree HEAD is `24ad2d0`) and save `openspec/changes/observability/baseline.json`.
- [ ] **Step 2:** Scaffold `packages/telemetry` from `packages/sample`; name `@livespec/telemetry`, license field per AGENTS.md, exports `.` → `./src/index.ts`, `./client` → `./src/client.ts`; `bun install`.
- [ ] **Step 3:** Write `scrub.vectors.json` with at least: URL `?t=SECRET` in `request.url` and `breadcrumbs[].data.url`; `request.headers.cookie`, `authorization`; `extra.forgeToken`; message with `ghp_` + 36 chars and `github_pat_` + 30 chars; `"Bearer abc.def"`; keys `prompt`, `content`, `env`, `diff`, `args`; `request.cookies`/`data`/`env`/`query_string` removed; `environment` and `release` top-level kept; nested arrays; a `kind: "log"` vector whose `body` message is kept while `attributes.prompt` is filtered and a `ghp_` token inside the message is filtered.
- [ ] **Step 4:** Write `scrub.test.ts`: for each vector `expect(scrub(v.input)).toEqual(v.expected)`; plus "does not mutate input" and "handles circular references" (cycle replaced by `[Circular]`). Run `bun test packages/telemetry` → FAIL.
- [ ] **Step 5:** Implement `scrub` and `scrubLog` in `scrub.ts` with the rules of design D10 as two tables (key regexes, string regexes); the test dispatches on `kind`. Run → PASS.
- [ ] **Step 6:** Write `settings.test.ts`: `telemetrySettings` undefined without DSN; `piAcpEnv` for scenario values (`http://k@127.0.0.1:18080/1`, `dev`, 0.5, logs true → exact 4 keys, no release) and (release `0.3.0`, logs false → `PI_ACP_SENTRY_RELEASE=0.3.0`, `PI_ACP_SENTRY_LOGS=false`); `piAcpEnv(undefined)` → `{}`. Implement; PASS.
- [ ] **Step 7:** `bun run typecheck && bun run lint && bun run format:check`; commit `feat(telemetry): scrubber, settings and binary baseline`.

---

## Task 2: Daemon Sentry adapters — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/telemetry/src/{sentry-api.ts,testing.ts,tracer.ts,tracer.test.ts,logger.ts,logger.test.ts,web.ts,web.test.ts,page-head.ts,page-head.test.ts,propagator.ts,daemon.ts,daemon.test.ts,init-options.ts,init-options.test.ts}`
- Modify: `packages/telemetry/package.json` (deps `@sentry/bun@11.23.0`, `@livespec/logging`; export `./testing`), `packages/telemetry/src/index.ts`, `bun.lock`

**Interfaces:** Consumes Task 1. Produces `SentryApi`, `createRecordingSentry()` (in `./testing`: records spans with parent ids, events, logs, trace ids), `createSentryTracer`, `createForwardingLogger`, `WebTelemetry`, `noopWebTelemetry`, `TracePropagator`, `noopPropagator`, `DaemonTelemetry`, `startDaemonTelemetry`, `daemonInitOptions`, `browserInitOptions`.

- [ ] **Step 1:** Write `createRecordingSentry()` with a span stack, deterministic trace ids, and `continueTrace` parsing `sentry-trace` (`<32hex>-<16hex>[-<0|1>]`; malformed → new trace).
- [ ] **Step 2:** `tracer.test.ts`: run `describeTracerContract("sentry tracer", …)` from `@livespec/contracts/testing`; "nesting and attributes" (inner child of outer, attribute `a`=1); "rejected fn sets error status and rejects with E"; "recordError captures on span". FAIL → implement `createSentryTracer` (status code 2 on throw/reject) → PASS.
- [ ] **Step 3:** `logger.test.ts`: `describeLoggerContract` against the forwarding logger over a temp-dir file logger; "warn goes to file and to Sentry log"; "logs false sends nothing"; "throwing SDK still writes the file"; "fields are scrubbed (`prompt` filtered)"; "child fields reach both". FAIL → implement → PASS.
- [ ] **Step 4:** `page-head.test.ts`: `renderPageHead` output holds the JSON script and both meta tags; "page config escapes `<`" (environment `"</script>"` yields no literal `</script>` inside the JSON); meta attribute values are HTML-escaped. FAIL → implement `page-head.ts` → PASS.
- [ ] **Step 5:** `web.test.ts`: `traceRequest` continues `sentry-trace` trace T and names span `GET /x` (route id) or the path; "request without trace headers starts a new trace and records `http.response.status_code`"; request to `/?t=SECRET` → no recorded string contains `SECRET` (span name uses pathname only, no URL attribute with a query); the `pageHead` passed to `fn` carries a `sentry-trace` whose trace id equals the request span's (computed inside the span, before `fn`); `captureError` captures on the active span for status ≥ 500 or undefined, not for 404; `noopWebTelemetry.traceRequest` passes `""`. `propagator.ts`: `inject()` returns trace data, `noopPropagator.inject()` → `{}` ("Propagator without a DSN"). FAIL → implement `web.ts` (span + capture only; uses `renderPageHead`) and `propagator.ts` → PASS.
- [ ] **Step 6:** `init-options.test.ts`: `daemonInitOptions` holds dsn, environment `dev`, `tracesSampleRate`, `enableLogs`, `sendDefaultPii: false`, tag `service: "daemon"`, release only when set, and `beforeSend`/`beforeSendTransaction`/`beforeBreadcrumb` return `scrub(input)`, `beforeSendLog` returns `scrubLog(input)` (message kept); `browserInitOptions` same with `service: "browser"`. Implement → PASS.
- [ ] **Step 7:** `daemon.test.ts` with a fake `load` returning a stub module that records `init` options and exposes the `SentryApi` surface: `startDaemonTelemetry` calls `init` once with `daemonInitOptions` and integrations filter that drops `BunServer`; `close()` calls `close(2000)` and resolves when the stub's flush returns false (test "close() resolves when flush times out"). Implement (default `load = () => import("@sentry/bun")`) → PASS.
- [ ] **Step 8:** Gates as Task 1 Step 7; commit `feat(telemetry): daemon tracer, logger and web telemetry adapters`.

---

## Task 3: Composition root and web server wiring — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Modify: `apps/web/src/lib/server/composition/{tokens.ts,wire.ts,compose.ts,request.ts}`, `apps/web/src/hooks.server.ts`, `apps/web/src/app.html`, `apps/web/package.json` (devDependency `@livespec/telemetry`)
- Create: `apps/web/src/routes/telemetry.remote.ts`, `tests/support/fake-ingest.ts`
- Test: `tests/web/composition/{wire.test.ts,compose.test.ts,request.test.ts}`, `tests/web/telemetry/remote-error.test.ts`

**Interfaces:** Consumes Task 2. Produces `WebTelemetryToken`, `TracePropagatorToken`, modified `AppAdapters`, `composeApp(config, { err?, loadSentry? })`.

- [ ] **Step 1:** `wire.test.ts`: with `telemetry` set, disposal order calls `telemetry.close` after the logger close and before store destroy; without it, `WebTelemetryToken` → `noopWebTelemetry`, `TracePropagatorToken` → `noopPropagator`. FAIL → bind telemetry right after the store in `wireApp` → PASS.
- [ ] **Step 2:** `compose.test.ts`: "No DSN binds the no-op tracer" (`loadSentry` spy never called, `Tracer` is `noopTracer`); "DSN binds the Sentry adapters" (fake loader; `Tracer` is not `noopTracer`; dispose → close recorded before store closed); "composition failure closes telemetry" (DSN set, migration forced to fail → telemetry `close` called, store destroyed, original error rethrown); existing four scenarios unchanged. FAIL → gate on `telemetrySettings(config)` in `composeApp`, wrap the file logger with `createForwardingLogger`, `wireApp` binds `telemetry.tracer` when telemetry is present (one source for the tracer), close telemetry in the catch path → PASS.
- [ ] **Step 3:** `request.test.ts`: update the existing app registries and `newEvent()` to bind `WebTelemetryToken` (noop) and carry `request` and `route`; new tests: the handle calls `traceRequest` with `event.route.id` and the response status; `resolve` receives a `transformPageChunk` that replaces `%livespec.telemetry%` with the `pageHead` given by `traceRequest`, using a replacer function (a head containing `$&` is inserted literally); with noop the placeholder becomes `""` and no `sentry-trace` meta appears ("Page without a DSN"). FAIL → change `createHandle`: `RequestEventLike` = `{ locals; request: Request; route: { id: string | null } }`, `resolve: (event: E, opts?: { transformPageChunk?: (i: { html: string; done: boolean }) => string | undefined }) => R | Promise<R>` → PASS.
- [ ] **Step 4:** Add `%livespec.telemetry%` in `app.html` `<head>`; add `handleError` in `hooks.server.ts` resolving `WebTelemetryToken` from `event.locals.scope` (guard when absent) and calling `captureError(error, status)`.
- [ ] **Step 5:** Add `telemetry.remote.ts` `raiseTestError` (reads telemetry state via `getRequestEvent().locals.scope.resolve(WebTelemetryToken) !== noopWebTelemetry`).
- [ ] **Step 6 (write after Step 3 and before Steps 4–5, run FAIL, then PASS after Step 5; a compiled binary that cannot load `@sentry/bun` is an escalation, not a test fix):** `tests/support/fake-ingest.ts` (`startFakeIngest`) and `remote-error.test.ts`: build and spawn the compiled binary as `tests/web/executable.test.ts` does, with `LIVESPEC_TELEMETRY_DSN` = fake ingest DSN and `--no-open`; authenticate with the printed `?t=` URL (follow the 303 to get the cookie; this first request also checks the token); call `raiseTestError` over HTTP with header `sentry-trace: <T>-<span>-1` at the endpoint SvelteKit generates (resolve the remote id from the build output under `apps/web/.svelte-kit/output/server` and record how in a test comment); close the daemon (SIGTERM, flush). Assert: an error event and an `http.server` transaction both with trace id T and tag `service` `daemon`; no envelope contains the token value.
- [ ] **Step 7 (early spike):** run `bun scripts/measure-binary.ts` and record the numbers (no budget, see design D11). A compiled binary that fails to load `@sentry/bun` → stop and escalate.
- [ ] **Step 8:** `bun run check`; commit `feat(web): DSN-gated telemetry in the composition root and request handle`.

---

## Task 4: Browser telemetry — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 3

**Files:**
- Modify: `packages/telemetry/src/client.ts`, `packages/telemetry/package.json` (dep `@sentry/sveltekit@11.23.0`), `bun.lock`
- Create: `packages/telemetry/src/client.test.ts`, `apps/web/src/hooks.client.ts`, `tests/web/telemetry/bundle.test.ts`

**Interfaces:** Consumes `browserInitOptions` (Task 2). Produces `readPageConfig(doc)`, `startBrowserTelemetry(doc, deps)`, `browserHandleError(error)`.

- [ ] **Step 1:** `client.test.ts` with a minimal `Document` stub: no `#livespec-telemetry` → returns false and `load` never called ("Page without a DSN"); with settings → `init` called with page DSN, environment, sample rate, `browserTracingIntegration()` result and tag `service: "browser"` ("Browser starts from the page settings"), and the page `sentry-trace`/`baggage` meta is what the SDK reads for the pageload trace (assert the meta values reach the init path or the stub's `continueTrace`). FAIL → implement → PASS. Check at `bun add` that `@sentry/sveltekit@11.23.0` accepts `@sveltejs/kit` 3.5.0 (peer `2.x || 3.x`).
- [ ] **Step 2:** `hooks.client.ts`: `export const init = () => startBrowserTelemetry(document)`; `handleError` forwards to `captureException` when started.
- [ ] **Step 3:** `bundle.test.ts`: build the web app; render a page once with a DSN `http://bundle-check@127.0.0.1:1/1` through the server; grep every file under `apps/web/build/client` (and the compiled client assets) for `bundle-check` → none ("DSN never bundled").
- [ ] **Step 4:** `bun run check`; commit `feat(web): browser telemetry from page settings`.

---

## Task 5: Outbox effect spans — implements 5

**Covers:** 5.1, 5.2
**Difficulty:** Easy
**Blocked by:** Task 1

**Files:**
- Modify: `packages/store/src/outbox/{effect-runner.ts,effect-dispatcher.ts}`, `packages/store/package.json` (dep `@livespec/contracts` workspace)
- Test: `packages/store/src/outbox/effect-runner.test.ts` (or a new `effect-tracing.test.ts`)

- [ ] **Step 1:** Test "Effect attempt span": dispatcher with a recording tracer (local test double implementing `Tracer`), effect kind `forge.comment` failing once then succeeding → two `outbox.effect` spans with `effect.kind`, first with recorded error; attributes exclude payload and idempotency key. Test "no tracer keeps behaviour": existing suite unchanged. FAIL.
- [ ] **Step 2:** Add `tracer?: Tracer` to both options; wrap the handler call in `tracer.span("outbox.effect", …, { "effect.id": id, "effect.kind": kind })` when present, `recordError` before rethrow. PASS.
- [ ] **Step 3:** `bun test packages/store && bun run typecheck`; commit `feat(store): outbox effect spans through the Tracer port`.

---

## Task 6: pi-acp telemetry — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5, 6.6
**Difficulty:** Very Hard
**Blocked by:** Task 1 (vectors file)

**Files:**
- Modify: `Cargo.toml`, `crates/pi-acp/Cargo.toml`, `Cargo.lock`, `crates/pi-acp/src/{main.rs,launch.rs,sessions.rs,turn.rs}`
- Create: `crates/pi-acp/src/telemetry.rs`, `crates/pi-acp/src/scrub.rs`, `crates/pi-acp/src/turn_trace.rs`, `crates/pi-acp/tests/telemetry.rs`, `crates/pi-acp/tests/common/ingest.rs` (fake envelope endpoint on 127.0.0.1:0, records envelopes)

**Interfaces:** Consumes `scrub.vectors.json`, `PI_ACP_SENTRY_*` (Contracts). Produces `telemetry::init`, `scrub::scrub_value(&mut serde_json::Value)`.

- [ ] **Step 1:** Add deps per design D9 (workspace `sentry = { version = "0.49.6", default-features = false, features = ["backtrace","contexts","panic","ureq","rustls","tracing","logs"] }`, whose `tracing` feature provides the `sentry-tracing` layer as `sentry::integrations::tracing`; `tracing`; `tracing-subscriber` with `registry`); `cargo build -p pi-acp`.
- [ ] **Step 2:** `scrub.rs` unit test reading `../../packages/telemetry/src/scrub.vectors.json` via `include_str!`, asserting each vector (`kind: "log"` through `scrub_log`, message kept). FAIL → implement same rules as `scrub.ts` → PASS.
- [ ] **Step 3:** `telemetry.rs` unit tests: `parse` with no DSN → `Ok(None)`; rate `2`, logs `maybe` or a DSN that does not parse → `Err` naming the variable; `PI_ACP_SENTRY_LOGS=false` disables logs; options carry tag `service=pi-acp`, environment, release only when set, `send_default_pii=false`, `before_send`/`before_send_transaction` scrub. Implement `init`, hold the guard in `main` before the tokio runtime; tracing subscriber writes only to Sentry layer (never stdout).
- [ ] **Step 4:** `launch.rs` test: `env_overrides().remove` contains all five `PI_ACP_SENTRY_*`; implement.
- [ ] **Step 5:** `turn_trace.rs` unit tests (with `sentry::test::with_captured_envelopes`): `continue_from` with valid `sentry-trace` T yields an `acp.turn` transaction with trace T; malformed or absent → new trace; `tool_started`/`tool_ended` create `acp.tool` children named after the tool, failed → error status. Implement `TurnTrace` (per-turn `Hub::new_from_top(Hub::current())` with the transaction on its scope). Wire it: `sessions.rs::start_prompt` builds `TurnTrace::continue_from(request.meta.as_ref())` and spawns `turn.run().bind_hub(trace.hub())`; `turn.rs` `stream()` calls `tool_started`/`tool_ended` on `tool_execution_start`/`_end` and `finish` at turn end. Test-only panic trigger `PI_ACP_TEST_PANIC_ON_PROMPT` in `turn.rs`.
- [ ] **Step 6:** `tests/telemetry.rs` against the real binary, fake pi and the fake ingest; each test closes the adapter's stdin and waits for exit so the guard flushes before asserting: "no DSN sends nothing" (ingest receives zero requests after a turn); "turn continues the daemon trace" (`acp.turn` transaction with trace T, `acp.tool` span per tool event in the fixture); "panic under the turn trace" (panic event trace id T); "malformed sentry-trace starts a new trace" (transaction trace ≠ input, turn completes); "pi does not see the DSN" (fake pi recorded env has no `PI_ACP_SENTRY_*`); "invalid sample rate" (one stderr line naming the var, `initialize` answered). FAIL first where applicable, then PASS.
- [ ] **Step 7:** `cargo fmt --check && cargo clippy -p pi-acp --all-targets -- -D warnings && cargo test -p pi-acp`; `cargo build --release --target x86_64-unknown-linux-musl -p pi-acp` if the toolchain is present (else record in apply.md); commit `feat(pi-acp): Sentry telemetry with trace continuation from _meta`.

---

## Task 7: Smoke check and docs — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4
**Difficulty:** Normal
**Blocked by:** Task 3, Task 4, Task 5, Task 6

**Files:**
- Modify: `AGENTS.md`, `tests/repo/agents-md.test.ts`
- Create: `openspec/changes/observability/measure-after.json`

- [ ] **Step 1:** Extend `agents-md.test.ts` to require a section `## Telemetry smoke check (Rustrak)` containing `LIVESPEC_TELEMETRY_DSN`. FAIL.
- [ ] **Step 2:** Write the section: create a project in the local Rustrak (`http://127.0.0.1:18080`, container `vr-rustrak`) and copy its DSN; `LIVESPEC_TELEMETRY_DSN=<dsn> bun run --filter @livespec/web dev`; open the page, call `raiseTestError` from the page (dev console: the remote function module), check in Rustrak: the error, an `http.server` transaction, a browser pageload transaction sharing its trace id, and a log line. PASS.
- [ ] **Step 3:** Run `bun scripts/measure-binary.ts --out openspec/changes/observability/measure-after.json` and record size and start time (information only, no budget).
- [ ] **Step 4:** Run the smoke check against `vr-rustrak`; record outcome (trace ids observed) for apply.md.
- [ ] **Step 5:** `bun run check`, `cargo test -p pi-acp`, `cargo clippy`; commit `docs: Rustrak telemetry smoke check`.

---

## Scenario → test

- Composition root: Container from AppConfig → `tests/web/composition/compose.test.ts` (existing)
- Composition root: Settings reach the adapters → `compose.test.ts` (existing)
- Composition root: Store is closed last → `compose.test.ts` (existing)
- Composition root: Container from fakes → `tests/web/composition/wire.test.ts` (existing)
- Composition root: No DSN binds the no-op tracer → `compose.test.ts` "No DSN binds the no-op tracer"
- Composition root: DSN binds the Sentry adapters → `compose.test.ts` "DSN binds the Sentry adapters"
- Daemon without a DSN → `compose.test.ts` "No DSN binds the no-op tracer"
- Page without a DSN → `tests/web/composition/request.test.ts` (placeholder → `""`) and `client.test.ts` "no settings starts nothing"
- pi-acp without a DSN → `crates/pi-acp/tests/telemetry.rs` "no DSN sends nothing"
- Spawn environment from the app config → `packages/telemetry/src/settings.test.ts`
- Spawn environment with release and logs off → `settings.test.ts`
- Service tags → `init-options.test.ts` (daemon, browser) and `telemetry.rs` unit test (pi-acp)
- Release only when set → `init-options.test.ts` and `telemetry.rs` unit test
- pi does not see the DSN → `crates/pi-acp/tests/telemetry.rs` and `launch.rs` unit test
- Invalid sample rate → `crates/pi-acp/tests/telemetry.rs` "invalid sample rate"
- Span nesting and attributes → `packages/telemetry/src/tracer.test.ts`
- Errors pass through a Sentry span → `tracer.test.ts`
- Logs go to both sinks → `logger.test.ts`
- Log forwarding off → `logger.test.ts`
- Forwarding failure is swallowed → `logger.test.ts`
- Remote function error is captured on the request span → `tests/web/telemetry/remote-error.test.ts`
- Query string never recorded → `web.test.ts` and `remote-error.test.ts`
- Request without trace headers → `web.test.ts`
- Page carries settings and trace → `web.test.ts` (`pageHead`) and `request.test.ts`
- Browser starts from the page settings → `packages/telemetry/src/client.test.ts`
- DSN never bundled → `tests/web/telemetry/bundle.test.ts`
- Browser and daemon share a trace (smoke) → manual smoke check, Task 7 Step 4
- Effect attempt span → `packages/store/src/outbox` tracing test
- Propagator without a DSN → `web.test.ts` (`noopPropagator`)
- Turn continues the daemon trace → `crates/pi-acp/tests/telemetry.rs`
- Panic under the turn trace → `crates/pi-acp/tests/telemetry.rs`
- URL token is removed → `scrub.test.ts` vectors
- Forge token is removed → `scrub.test.ts` vectors
- Cookies and authorization are removed → `scrub.test.ts` vectors
- Prompt and file contents are removed → `scrub.test.ts` vectors
- Shared vectors → `scrub.test.ts` and `crates/pi-acp/src/scrub.rs` tests
- Documented smoke check → `tests/repo/agents-md.test.ts`

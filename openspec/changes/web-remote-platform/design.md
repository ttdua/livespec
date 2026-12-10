## Context

- `apps/web/src/main.ts` passes `serve: (port, fetch) => Bun.serve({ hostname, port, fetch })`; no `idleTimeout`, so Bun's 10 s default applies. `packages/adapter-bun/src/handler.js` calls `bun_server.timeout(request, 0)` for `text/event-stream`, untested through the binary.
- Kit 3.5.0 already writes `: keep-alive` every 30 s on `query.live` (`KEEP_ALIVE_INTERVAL`), too slow for the 15 s target and not under our control.
- `createHandle` (`composition/request.ts`) wraps `resolve` in `WebTelemetry.traceRequest`, which names the span `${method} ${routeId ?? pathname}`; it ends when `resolve` returns the `Response`, before a stream body is read. The request scope is also disposed at that point.
- Kit records `sveltekit.remote.call.{type,name,file}` only on its own span, and only with `kit.tracing.server` on. `reportServerError` skips `kind: "validation"` silently.
- The guard (`daemon/guard.ts`) checks `Host` and `Origin` only (D11, `app-daemon` spec).

## Goals / Non-Goals

**Goals:**
- Event streams stay open while idle, and closing one aborts `request.signal`, proven through the compiled binary.
- Remote calls and live streams are traced under their function name; validation failures leave a value-free debug log.
- A repository test catches misplaced, mixed-export and unimported remote files.

**Non-Goals:**
- No authentication change (no cookie or token), no change to `ui-shell-dialogs` code, no change to the vendored adapter fork.
- No new telemetry sink or Sentry package.

## Decisions

1. **`idleTimeout` and heartbeat live in the daemon, not in the adapter fork.** `main.ts` passes `idleTimeout: IDLE_TIMEOUT_SECONDS` (120, a named constant; Bun's maximum is 255) to `Bun.serve`, so a slow non-stream response is not cut at 10 s. A `withStreamHeartbeat(handler)` wrapper in `lib/server/daemon/` sits inside the guard: for a response with `content-type: text/event-stream` it returns a pass-through `ReadableStream` that enqueues `: heartbeat\n\n` after 15 s without a chunk (timer reset on every chunk), forwards `cancel` to the source reader, and clears its timer on close, error and cancel. Alternative: patch `handler.js` — rejected: it widens the documented fork divergence for a daemon concern, and the wrapper is unit-testable with `Request`/`Response` only. The adapter's `timeout(request, 0)` stays as the primary guard; `idleTimeout` is the fallback.
2. **Abort propagation is tested, not assumed.** Kit aborts `request.signal` when the client disconnects; the wrapper must forward `cancel` so Bun sees the abort. The compiled binary holds no dev fixture (a test asserts it), so the binary test opens the real `waitingForYou` live query on a temp data dir, stays idle 20 s expecting a heartbeat, closes it and expects the server to stay healthy. The abort itself is not observable from outside the binary; it is proven with a real `Bun.serve` started from `serveOptions` and `withStreamHeartbeat` around a handler that exposes `request.signal`, the same wiring `main.ts` uses. A 12 s non-stream response in that server proves `idleTimeout`.
3. **Remote-call span name comes from Kit, with a spike first.** The remote id is a hash, so `traceRequest` cannot name the span before `resolve`. Task group 1 is a spike with two outcomes: (a) enable `kit.tracing.server` and read `sveltekit.remote.call.name`/`file` from the active span, then rename our request span through the `WebTelemetry` seam; (b) if Kit tracing does not coexist with `@sentry/sveltekit` here, generate an id→`file/name` map at build time. Either way the seam is one `WebTelemetry` method (`nameRemoteCall(call, fn, status)`, which runs the call in a child span `remote:<file>/<name>` of the request span and records its status) so the choice is internal; `SentryApi` gains manual spans and `getActiveSpan` for it and for stream spans; the span name is `remote:<file>/<name>` with `file` as Kit reports it (to be confirmed by the spike; the spec scenario uses `src/routes/greeting.remote.ts`).
4. **A live stream gets its own span.** `createHandle` detects a `text/event-stream` response and wraps its body so a new `WebTelemetry.traceStream` span (op `http.server.stream`, same name as the call, child of the request span's trace) ends on close, error or cancel. The request `http.server` span keeps ending at response return, as the existing spec says. Alternative: keep the request span open until stream end — rejected: it changes an existing requirement and keeps the request scope's lifetime coupled to the stream.
5. **Validation failures are logged in `reportServerError`.** For `kind: "validation"` it calls `Logger.debug("remote validation failed", { call, issues: [paths] })` (`call` is `<file>/<name>` from `ValidationError`'s `{ name, file }`, else the route id) where `paths` are the issue field paths only, never input values or messages. Best effort, never throws, like the rest of the function.
6. **Repository test is static.** `tests/repo/remote-files.test.ts` lists `apps/web/src/**/*.remote.ts` and checks: location (`src/lib/features/<feature>/remote/` or `src/routes/`), every `export` is a call to `query`, `form`, `command` or `prerender` (including `.batch`, `.live`, `.for`), and reachability from `src/hooks.server.ts`, `src/hooks.client.ts` or any `src/routes/**/+*` file through static imports (transitive) that resolve relative paths, `#lib`, `$lib`, `#dev-adapters`, `#dev-extensions`, barrel files and `.svelte` files; roots are every `src/routes/**/+*` file and the hook files, and dynamic `import()` does not count. Negative cases use small fixtures under `tests/repo/fixtures`. Alternative: ask Kit's build manifest — rejected: slower, not available to `bun test`.
7. **Guard tests use the real `guard` with a stub handler** for the `POST /_app/remote/<hash>` and `GET` event-stream cases (Host/Origin matrix), plus one compiled-binary case for the live `GET`. No cookie is asserted (D11).
8. **Docs.** `30-platform.md` §1b and the brief bullet drop "URL token cookie" for "Host and Origin checks".

## Risks / Trade-offs

- [Kit tracing does not combine with `@sentry/sveltekit` or loses the name] → spike first, build-time id map as fallback; the `WebTelemetry` seam hides the choice.
- [Heartbeat wrapper buffers or delays chunks] → pass-through with no copying; unit test asserts order and `cancel` propagation.
- [A 20 s idle test makes `bun run check` slower] → only that one test waits; it shares the binary build already done by `executable.test.ts`, and runs the guard cases in the same launch.
- [Static import analysis misses a dynamic import] → documented limit: only static imports count; a dynamic import of a remote file fails the test and must become static, which matches Kit's own module-graph rule.
- [`idleTimeout` 120 s still cuts a long silent non-stream request] → long operations report progress through events (§1b); revisit if one needs more.

## Migration Plan

No data or config migration. Rollback is a revert; the new spans are additive and the heartbeat is a comment line SSE clients ignore.

## Open Questions

None beyond the spike in decision 3 (Kit tracing vs build-time map), whose outcome stays behind the `WebTelemetry` seam, and a check in the same spike that Kit's client ignores `: heartbeat` comments (it already ignores Kit's own `: keep-alive`).

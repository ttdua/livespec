# web-remote-platform Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Make the daemon keep live streams open while idle, trace remote calls and streams by function name, log validation failures, and test remote file conventions.

**Architecture:** A pass-through stream wrapper and `idleTimeout` in the daemon; two new `WebTelemetry` methods (`nameRemoteCall`, `traceStream`) used by `createHandle`; a debug log in `reportServerError`; a static repository test. Anything owned by another change uses `domain-contracts` ports and in-memory fakes.

**Tech Stack:** Bun 1.4, SvelteKit 3.5, TypeScript strict, `bun test`, oxlint/oxfmt, Valibot; TDD, `coding-standards` and `svelte-coding-standards`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `IDLE_TIMEOUT_SECONDS` | new | `export const IDLE_TIMEOUT_SECONDS = 120` in `daemon/serve-options.ts` (moved from stream-heartbeat.ts: it belongs with the listener options) | no |
| `HEARTBEAT_INTERVAL_MS` | new | `export const HEARTBEAT_INTERVAL_MS = 15_000` | no |
| `withStreamHeartbeat` | new | `(handler: FetchHandler, opts?: { intervalMs?: number }) => FetchHandler`; wraps a `text/event-stream` body, enqueues `: heartbeat\n\n` after `intervalMs` without a chunk | no |
| `SentryApi` | modified | gains `startSpanManual(opts, parent?)` returning a span with `end()`, `setStatus` and `setAttribute`, `getActiveSpan()` and `withActiveSpan(span, fn)`; implemented by the real SDK binding in `sentry-api.ts` and by the recording fake in `testing.ts` | no |
| `WebTelemetry.nameRemoteCall` | new | `nameRemoteCall<R>(call: { file: string; name: string } \| undefined, fn: () => Promise<R>, status: (r: R) => number): Promise<R>`; runs `fn` in a child span `remote:<file>/<name>` of the request span, recording the status; with `undefined` it just runs `fn` | no |
| `WebTelemetry.traceStream` | new | `traceStream(name: string, body: ReadableStream<Uint8Array>, isCancel?: (error: unknown) => boolean): ReadableStream<Uint8Array>` (an `AbortError` or an error accepted by `isCancel` counts as a cancel); starts a span `name`, ends it on close, error (status error, captured once) or cancel (ok) | no |
| `noopWebTelemetry` | modified | gains the two methods above as pass-throughs | no |
| `ServerErrorLike` | modified | gains optional top-level `issues?` and `remote?: { file: string; name: string }` (Kit's `CaughtError` shape); `event.locals` gains `remoteFailure?: { status: number }` set by `reportServerError` so the remote span records the real status (Kit answers a failed remote call with HTTP 200); the validation branch uses it, else the route id | no |
| `serveOptions` | new | `(port: number, fetch: FetchHandler)` returning the readonly literal `{ hostname: "127.0.0.1", port, fetch, idleTimeout: IDLE_TIMEOUT_SECONDS }`, used by `main.ts` | no |
| `reportServerError` | modified | for `kind: "validation"` writes `Logger.debug("remote validation failed", { call, issues })`; `issues` is the list of field paths; still never throws | no |
| `createHandle` | modified | `(getApp, remoteFiles = {})`; `remoteFiles` is the hash→file map from the virtual module `virtual:livespec/remote-files` built by `apps/web/remote-files-plugin.ts` | no |
| `tests/repo/remote-files.test.ts` | new | repository test; rules: location, exports, reachability | no |

`call` is derived in `createHandle` from the request path (`/_app/remote/<hash>/<name>`) and a build-time `hash → file` map (design.md decision 3); the shape of `nameRemoteCall` is unchanged. `file` is the posix path relative to `apps/web`, e.g. `src/routes/greeting.remote.ts`.

---

## Task 1: Remote call naming spike — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Hard
**Blocked by:** none

Files: modify `openspec/changes/web-remote-platform/design.md` (decision 3 outcome); modify `packages/telemetry/src/web.test.ts`.

- [ ] **Step 1:** In a scratch run of the dev server (`LIVESPEC_DATA_DIR=<dir> bun run --filter @livespec/web dev`), call `getGreeting` and read what Kit exposes for `sveltekit.remote.call.name`/`file` (enable `kit.tracing.server` in `apps/web/vite.config.ts` if needed); check it coexists with `sentrySvelteKit`.
- [ ] **Step 2:** If Kit tracing works, keep it; otherwise design a build-time id→`file/name` map. Write the outcome and the exact `file` format into design.md decision 3 and into the contract table above.
- [ ] **Step 3:** Confirm Kit's client ignores a `: heartbeat` SSE comment (it ignores `: keep-alive`); note it in design.md.
- [ ] **Step 4:** Write the failing test in `packages/telemetry/src/web.test.ts`: `nameRemoteCall({file:"src/routes/greeting.remote.ts", name:"getGreeting"})` produces a span `remote:src/routes/greeting.remote.ts/getGreeting` in the request trace with the recording SDK fake; `undefined` produces none.
- [ ] **Step 5:** (Outcome: URL + build-time map, Kit tracing rejected, `: heartbeat` is ignored by Kit's client; see decision 3. The test is committed as `test.skip` with a `TODO(task 3)` because it needs `SentryApi` additions.) Run it and see it fail for the right reason, then keep it uncommitted in the working tree until Task 3 makes it pass (a failing test must not reach a commit, since `bun run check` runs it). Commit only the design.md outcome: `docs(web-remote-platform): record remote call naming outcome`.

---

## Task 2: Stream heartbeat and idle timeout — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

Files: create `apps/web/src/lib/server/daemon/stream-heartbeat.ts`, `apps/web/src/lib/server/daemon/serve-options.ts`, `tests/web/daemon/stream-heartbeat.test.ts`, `tests/web/daemon/serve-options.test.ts`; modify `apps/web/src/lib/server/daemon/daemon.ts`, `apps/web/src/main.ts`, `tests/web/daemon/daemon.test.ts`.

- [ ] **Step 1:** Write `tests/web/daemon/stream-heartbeat.test.ts` (fake `setTimeout` via a injected scheduler or short `intervalMs`): heartbeat after idle, timer reset on chunk, chunk bytes and order unchanged, non-stream body untouched, timer cleared and no write after close, error and cancel, `cancel` reaches the source.
- [ ] **Step 2:** Run it; expect failures (module missing).
- [ ] **Step 3:** Implement `withStreamHeartbeat` with a pull-based `ReadableStream` reading the source; one timer, reset per chunk, cleared in `finally` and `cancel`.
- [ ] **Step 4:** Run the tests until green.
- [ ] **Step 5:** In `daemon.ts` build `const handler = guard({ port: () => bound, handler: withStreamHeartbeat(deps.handler) })`; add a daemon test that a stream response through `guard` gets heartbeats.
- [ ] **Step 6:** Add `serveOptions(port, fetch)` and use it in `main.ts` (`Bun.serve(serveOptions(port, fetch))`); `serve-options.test.ts` asserts `idleTimeout: 120` and the loopback host, and starts a real `Bun.serve` with it to show a 12 s non-stream response completes (set `setDefaultTimeout(30_000)`).
- [ ] **Step 6b:** In the same file start a real `Bun.serve` with `withStreamHeartbeat` around a handler that exposes `request.signal`; after the client aborts, assert the signal aborted and the heartbeat timer is cleared.
- [ ] **Step 7:** `bun run lint && bun run typecheck`, commit `feat(app-daemon): keep live streams open while idle`.

---

## Task 3: Remote call and stream spans, validation log — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Hard
**Blocked by:** Task 1

Files: modify `packages/telemetry/src/sentry-api.ts`, `packages/telemetry/src/web.ts`, `packages/telemetry/src/web.test.ts`, `packages/telemetry/src/testing.ts` (recording fake: manual spans, end order, status), `apps/web/src/lib/server/composition/request.ts`, `apps/web/src/hooks.server.ts` (if the naming source needs wiring), `tests/web/composition/` request tests, `apps/web/vite.config.ts` (Vite plugin exposing the `hash → file` map as a virtual module, per decision 3); create a repository test that pins the hash function to Kit's `utils/hash.js`.

- [ ] **Step 0:** Review notes from Task 1: unskip the two `TODO(task 3)` tests and remove their `Naming` cast; the Vite plugin that builds the hash→file map fails the build on a duplicate hash; the request-path parser uses Kit's `base` and `app_dir` (fixed in this app: state it in a comment); add the repo test pinning the plugin's hash copy to Kit's `utils/hash.js` and to `1124t3j/getGreeting`.
- [ ] **Step 1:** Extend `web.test.ts` with failing tests: span status recorded for a failing call (500), argument and query string never recorded, `traceStream` ends on close, ends with `ok` on cancel, error status plus one captured exception on failure, telemetry off is a pass-through.
- [ ] **Step 2:** Extend `SentryApi` (real binding and recording fake) with manual spans and `getActiveSpan`; implement `nameRemoteCall` (child span with status) and `traceStream` in `createWebTelemetry` and `noopWebTelemetry` per the Task 1 outcome.
- [ ] **Step 3:** In `createHandle`, after `resolve`, wrap a `text/event-stream` response body with `web.traceStream(...)`; keep the request span ending at response return and the scope disposal unchanged. Add request tests with the SDK fake and a fake stream.
- [ ] **Step 4:** Write failing tests for `reportServerError` with `kind: "validation"`: one `debug` line, `call` and field paths only, no values or messages, no error capture, never throws when the logger throws.
- [ ] **Step 5:** Implement the validation branch; run `bun test packages/telemetry tests/web/composition`.
- [ ] **Step 6:** Lint, typecheck, commit `feat(observability): trace remote calls and streams by function`.

---

## Task 4: Guard and compiled-binary tests — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3

Files: modify `tests/web/daemon/guard.test.ts` (extend with the remote `POST` and live `GET` matrix; the file already covers Origin, Host and localhost); modify `tests/web/executable.test.ts`; create `tests/web/telemetry/remote-trace.test.ts`. The binary contains no dev fixture (asserted in `executable.test.ts`), so the binary tests use the real `waitingForYou` live query with a temp data dir; no test-only route is added.

- [ ] **Step 1:** Extend `guard.test.ts` with the matrix, using a spy handler: `POST /_app/remote/abc` and live `GET` with foreign `Origin`, foreign `Host`, `Origin: null` → 403 and spy not called; `Host: 127.0.0.1:<port>` with and without `Origin` → spy called; `localhost` live `GET` → 307; no cookie anywhere.
- [ ] **Step 2:** In `executable.test.ts` add: `waitingForYou` opened through the compiled binary receives a `: heartbeat` and stays open for 20 s; after the client closes it the server still answers `/_livespec/health`. The server-side abort and the slow non-stream response are covered in Task 2 at `Bun.serve` level (see `serve-options.test.ts`), because the abort is not observable from outside the binary.
- [ ] **Step 3:** Add the trace test: with a DSN pointing at a fake ingest (reuse the pattern of `tests/web/telemetry/remote-error.test.ts`), a remote call and a live stream appear as `remote:<file>/<name>` and the stream span ends after close.
- [ ] **Step 4:** Run `bun test tests/web` (expect about 25 s extra for the idle wait) and fix until green.
- [ ] **Step 5:** Commit `test(app-daemon): guard and compiled-binary coverage for remote traffic`.

---

## Task 5: Remote file repository test and docs — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Normal
**Blocked by:** none

Files: create `tests/repo/remote-files.test.ts`, `tests/repo/fixtures/remote-files/` (ok, wrong-folder, bad-export, unimported, dynamic-import, alias-only cases); modify `docs/design/workbench/30-platform.md`, `docs/design/workbench/04-change-briefs.md`; modify existing remote files only if the test finds a real violation.

- [ ] **Step 1:** Write the test with an exported `checkRemoteFiles(root)` helper and fixture-driven failing cases for each rule (message names file and rule), including alias/barrel/`.svelte` reachability and dynamic-import rejection.
- [ ] **Step 2:** Implement the helper: list `*.remote.ts`, parse exports with `Bun.Transpiler().scan` or a small regex over `export` statements, resolve imports (relative, `#lib`, `$lib`, `#dev-adapters`, `#dev-extensions`, barrels, `.svelte`), BFS from the roots.
- [ ] **Step 3:** Run it on the real tree; fix genuine violations (for example `telemetry.remote.ts` stays reachable through `hooks.server.ts`).
- [ ] **Step 4:** Check `tests/repo/format-scope.test.ts` and the oxlint config ignore the new fixtures if needed. Edit the two docs: replace "URL token cookie" with "Host and Origin checks"; no other wording changes.
- [ ] **Step 5:** Run `bun run check`; commit `test(repo-scaffold): check remote file conventions`.

---

## Scenario → test

- Stream quiet for 20 seconds stays open → `tests/web/executable.test.ts` (compiled binary, 20 s idle)
- Closing the stream aborts the request signal → `tests/web/daemon/serve-options.test.ts` (real `Bun.serve` abort), `tests/web/daemon/stream-heartbeat.test.ts` (cancel forwarded) and `tests/web/executable.test.ts` (server stays healthy after close)
- Slow non-stream response is not cut at 10 seconds → `tests/web/daemon/serve-options.test.ts`
- Heartbeat stops after the stream ends → `tests/web/daemon/stream-heartbeat.test.ts` (close, error, cancel)
- Heartbeat timer restarts on data → `tests/web/daemon/stream-heartbeat.test.ts`
- Chunks pass through unchanged → `tests/web/daemon/stream-heartbeat.test.ts`
- Non-stream response keeps no heartbeat → `tests/web/daemon/stream-heartbeat.test.ts`
- Remote POST with foreign Origin is refused → `tests/web/daemon/guard.test.ts`
- Remote POST with foreign Host is refused → `tests/web/daemon/guard.test.ts`
- Live GET with foreign Origin or Host is refused → `tests/web/daemon/guard.test.ts`
- Same-origin remote POST is accepted without a cookie → `tests/web/daemon/guard.test.ts`
- Same-origin live GET is accepted without a cookie → `tests/web/daemon/guard.test.ts`
- Call is named by its function → `packages/telemetry/src/web.test.ts` and `tests/web/telemetry/remote-trace.test.ts`
- Failing call records its status → `packages/telemetry/src/web.test.ts`
- Unidentified call keeps the request name → `packages/telemetry/src/web.test.ts`
- Argument never recorded → `packages/telemetry/src/web.test.ts`
- Telemetry off adds nothing → `packages/telemetry/src/web.test.ts`
- Span ends when the stream ends → `packages/telemetry/src/web.test.ts` and `tests/web/telemetry/remote-trace.test.ts`
- Span ends on client cancel → `packages/telemetry/src/web.test.ts`
- Stream error ends the span with an error → `packages/telemetry/src/web.test.ts`
- Validation failure leaves a debug line → `tests/web/composition/` request test
- Value never logged → `tests/web/composition/` request test
- Not an error → `tests/web/composition/` request test
- Remote file in the wrong folder fails → `tests/repo/remote-files.test.ts`
- Remote file with a non-remote export fails → `tests/repo/remote-files.test.ts`
- Unimported remote file fails → `tests/repo/remote-files.test.ts`
- Remote file reached only through an alias or barrel passes → `tests/repo/remote-files.test.ts`
- Dynamic import does not count → `tests/repo/remote-files.test.ts`
- Conforming remote files pass → `tests/repo/remote-files.test.ts` (real tree)

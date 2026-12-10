## 1. Remote call naming spike

Blocked by: none

- [x] 1.1 Determine how a remote call's `<file>/<name>` reaches `WebTelemetry` (Kit `kit.tracing.server` attributes `sveltekit.remote.call.name`/`file`, else a build-time id map) and confirm Kit's client ignores a `: heartbeat` comment; record the outcome in design.md decision 3
- [x] 1.2 Add a telemetry test (skipped until group 3 implements it) for `remote:<file>/<name>` naming against the SDK fake

## 2. Stream heartbeat and idle timeout

Blocked by: none

- [x] 2.1 Write failing unit tests for `withStreamHeartbeat` (heartbeat after 15 s idle, timer reset on chunk, chunks unchanged, cleanup on close, error and cancel, non-stream untouched; fake timers)
- [x] 2.2 Implement `withStreamHeartbeat` in `apps/web/src/lib/server/daemon/` and apply it inside the guard in `daemon.ts`
- [x] 2.3 Add `serveOptions` with `idleTimeout` (named constant, 120 s), use it in `apps/web/src/main.ts`; test it with a real `Bun.serve`: a 12 s non-stream response completes, and a client abort aborts `request.signal` through `withStreamHeartbeat`

## 3. Remote call and stream spans, validation log

Blocked by: 1

- [ ] 3.1 Implement remote-call span naming in `packages/telemetry/src/web.ts` and `createHandle` (status recorded, no argument, unidentified call keeps the request name)
- [ ] 3.2 Implement the live-stream span (`traceStream`) ending on completion, error and cancel; cancel is not an error, failure is captured once
- [ ] 3.3 Log validation failures at `debug` in `reportServerError` with `<file>/<name>` and field paths only; no error capture

## 4. Guard and compiled-binary tests

Blocked by: 2, 3

- [ ] 4.1 Guard tests at the daemon boundary: remote `POST` and live `GET` refused with foreign `Origin` and foreign `Host`, accepted on `127.0.0.1`, `localhost` live `GET` redirected, no cookie
- [ ] 4.2 Compiled-binary test: the real `waitingForYou` live query quiet for 20 s stays open and receives a heartbeat; after the client closes it the server stays healthy
- [ ] 4.3 Compiled-binary test: with a DSN to a fake ingest, a remote call and a live stream appear under `remote:<file>/<name>`

## 5. Remote file repository test and docs

Blocked by: none

- [x] 5.1 Write `tests/repo/remote-files.test.ts` (location, exports, reachability; negative fixtures under `tests/repo/fixtures`) and make existing remote files pass
- [x] 5.2 Correct the "URL token cookie" wording in `docs/design/workbench/30-platform.md` §1b and `04-change-briefs.md` to Host and Origin checks (D11)
- [ ] 5.3 Run `bun run check`

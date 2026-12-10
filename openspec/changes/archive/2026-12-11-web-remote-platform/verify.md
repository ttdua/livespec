# Verification Report

**Change**: `web-remote-platform`
**Verified at**: `2026-12-10 22:50`
**Iteration**: `1`
**Verifier**: parent session, with evidence collected by `superspec.verifier` and re-checked by the parent (worktree `/Users/naicoi/Projects/oss/livespec.web-remote-platform`, HEAD `82f802e`)

---

## 1. Structural Validation (`openspec validate web-remote-platform`)

- [x] The command passes for this change

```text
Change 'web-remote-platform' is valid   (exit 0)
5 warnings: requirement text longer than 500 characters (app-daemon x2, observability x2, repo-scaffold x1)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked (14 `- [x]`, 0 `- [ ]`, counted with grep in this run; `openspec instructions apply` reports 14/14)

| Open task | Reason | Blocks archive? |
|---|---|---|
| none | n/a | no |

---

## 3. Requirement Evidence

- [x] ADDED: implementation evidence for all 6 requirements
- [x] REMOVED / RENAMED: not applicable (all deltas are ADDED)

| Requirement | Operation | Status | Evidence (file:line) |
|---|---|---|---|
| app-daemon: Live streams stay open while idle | ADDED | Pass | `apps/web/src/lib/server/daemon/stream-heartbeat.ts:4,60-74` (15 s, event streams only), `serve-options.ts:4,7` (`idleTimeout` 120), `daemon.ts:76` (wrapped in the guard), `main.ts:18` |
| app-daemon: Host and Origin checks apply to remote and live requests | ADDED | Pass | `apps/web/src/lib/server/daemon/guard.ts:25-51` (403, 307 for localhost, no cookie) |
| observability: Remote call spans | ADDED | Pass | `packages/telemetry/src/web.ts:65-82`, `apps/web/src/lib/server/composition/request.ts:45-50`, `remote-call.ts:16-25`, `apps/web/remote-files-plugin.ts` |
| observability: Live stream spans | ADDED | Pass | `packages/telemetry/src/web.ts:83-125`, `request.ts:51-58` |
| observability: Validation failures are logged without values | ADDED | Pass | `request.ts:143-155,162-165` (debug line, field paths only, no capture) |
| repo-scaffold: Remote file conventions are tested | ADDED | Pass | `tests/repo/remote-files.test.ts` (`checkRemoteFiles`; location, export and reachability rules) |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test (28 scenarios)
- [x] The project test command was run fresh in this step

**Test command**: `bun run check` in the worktree (typecheck, lint, format:check, test, build)
**Result**: exit 0; `bun test`: 3461 pass, 0 fail across 396 files; build exit 0 (output in `/tmp/wrp-verify-check.log`)

| Scenario | Test |
|---|---|
| Stream quiet for 20 seconds stays open | `tests/web/executable.test.ts` (compiled binary, `waitingForYou`, heartbeat after >14 s) |
| Closing the stream aborts the request signal | `tests/web/daemon/serve-options.test.ts` (real `Bun.serve` abort), `stream-heartbeat.test.ts` (cancel reaches source); see warning 1 |
| Slow non-stream response is not cut at 10 seconds | `serve-options.test.ts` (12 s response) |
| Heartbeat stops after the stream ends | `stream-heartbeat.test.ts` (close, error, cancel, cancel during idle wait) |
| Heartbeat timer restarts on data | `stream-heartbeat.test.ts` "a chunk restarts the timer" |
| Chunks pass through unchanged | `stream-heartbeat.test.ts` "chunk bytes and order are unchanged" |
| Non-stream response keeps no heartbeat | `stream-heartbeat.test.ts` "non-stream response is returned as is" |
| Remote POST with foreign Origin / Host is refused | `tests/web/daemon/guard.test.ts` "remote and live requests" |
| Live GET with foreign Origin or Host is refused | `guard.test.ts` |
| Same-origin remote POST / live GET accepted without a cookie | `guard.test.ts` |
| Call is named by its function | `packages/telemetry/src/web.test.ts`, `tests/web/composition/request.test.ts`, `tests/web/telemetry/remote-trace.test.ts` |
| Failing call records its status | `web.test.ts`, `request.test.ts` (status through `locals.remoteFailure`) |
| Unidentified call keeps the request name | `web.test.ts`, `request.test.ts`, `tests/web/composition/remote-call.test.ts` |
| Argument never recorded | `web.test.ts`, `remote-trace.test.ts` |
| Telemetry off adds nothing | `web.test.ts`, `request.test.ts` |
| Span ends when the stream ends | `web.test.ts`, `request.test.ts`, `remote-trace.test.ts` |
| Span ends on client cancel | `web.test.ts` |
| Stream error ends the span with an error | `web.test.ts` |
| Validation failure leaves a debug line / value never logged / not an error | `request.test.ts`, `remote-trace.test.ts` (log file under the data dir) |
| Wrong folder / non-remote export / unimported / dynamic import / alias or barrel / conforming | `tests/repo/remote-files.test.ts` with fixtures under `tests/repo/fixtures/remote-files/` and the real tree |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions 1-8 in design.md match the code (idle timeout and heartbeat in the daemon, hash map naming, stream span, validation log, static repo test, guard tests, docs)
- [x] plan.md Contracts and the 7 apply.md "Contract deviations" match the code (`serve-options.ts`, `stream-heartbeat.ts`, `sentry-api.ts:20-26`, `web.ts:14-24,65,83`, `request.ts:66-68,104-115`, `virtual:livespec/remote-files` in `hooks.server.ts:5`)

**Drift warnings** (non-blocking):

- design.md decision 2 describes the abort proof; the server-side generator stop is proven only through the `serve-options` test, not through the compiled binary (see warning 1).
- Not verified: the design.md claim that Kit's client ignores `: heartbeat` was read from `runtime/client/sse.js` by the apply task but not re-read here; the compiled-binary test receives the heartbeat but does not run Kit's client.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain`: 0 lines before this file was written)

**Commit range**: `65d3aa5..82f802e` (22 commits; `apply.md` records `65d3aa5..880d152`, the receipt commit `82f802e` follows it). `packages/adapter-bun` has no diff.

---

## Issues

**CRITICAL**: none.

**WARNING**
1. "Closing the stream aborts the request signal" is covered only at `Bun.serve` level (`serve-options.test.ts:40`), not through the compiled binary, which only shows the server stays healthy. Recommendation: accept; the abort is not observable from outside the binary, and the scenario's server-side part is proven with the same `serveOptions` and `withStreamHeartbeat` wiring `main.ts` uses.
2. The test "a cancel while a read is pending…" (`packages/telemetry/src/web.test.ts:249`) also passes without the fix in `880d152`, so it does not prove that race. Recommendation: replace it with a deterministic test (a source whose `read()` resolves after `cancel`) when the next change touches `traceStream`.

**SUGGESTION**
1. Five `openspec validate` warnings about requirement length; split the long requirements into smaller ones when the specs are next edited.
2. `PREFIX = "/_app/remote/"` in `remote-call.ts` hard-codes Kit's `base` and `app_dir`; only the compiled-binary trace test would catch a change.
3. Reflow the long unwrapped line in `docs/design/workbench/30-platform.md` §1b.

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: proceed, noting the two warnings above (one scenario proven below the compiled-binary level; one regression test that does not prove its race)
- [ ] FAIL

**Next step**:

Run `/opsx-continue` with the worktree as working directory to create the finalize artifact, then `/opsx-archive`.

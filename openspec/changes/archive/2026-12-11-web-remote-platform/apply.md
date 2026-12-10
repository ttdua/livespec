# Apply Receipt

**Change**: `web-remote-platform`
**Iteration**: `1`
**Applied at**: `2026-12-10 22:20`
**Executor**: `subagent-driven-development` (superspec.implementer per lane, superspec.task-reviewer per task and for the whole branch)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.web-remote-platform`
- **Worktree branch**: `web-remote-platform`
- **Feature branch**: `change/web-remote-platform`
- **Base branch**: `main`

---

## Commits

- **Range**: `65d3aa5..880d152`
- **Count**: `21`

---

## Tasks

- **Completed**: `14 of 14` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

`bun run check` exits 0 at `880d152` (typecheck, lint, format, test, build).

---

## Contract deviations

- `IDLE_TIMEOUT_SECONDS`: lives in `daemon/serve-options.ts` instead of `stream-heartbeat.ts`; it belongs with the listener options.
- `serveOptions`: returns a readonly literal object instead of `Bun.ServeOptions`.
- `SentryApi`: also gains `withActiveSpan(span, fn)` (needed to capture a stream error inside the stream span's trace) and `setAttribute` on manual spans.
- `WebTelemetry.nameRemoteCall`: runs the call in a child span (op `http.server.remote`); `traceStream` has an optional third parameter `isCancel` and uses op `http.server.stream`. `remoteSpanName` and `RemoteCall` are new exports.
- `ServerErrorLike`: gains top-level `issues?` and `remote?` (Kit's `CaughtError` shape, not under `event`); `event.locals` gains `remoteFailure?: { status }` because Kit answers a failed remote call with HTTP 200, so the real status is recorded by `reportServerError`.
- `createHandle`: gains a second parameter `remoteFiles` (hash → file map) built by `apps/web/remote-files-plugin.ts` and exposed as `virtual:livespec/remote-files`; in a build only remote files that are in the bundle are mapped, so the dev fixture does not leak into the binary.
- Remote call naming: decided as a build-time hash → file map plus URL parsing, not Kit tracing (design.md decision 3).

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `65d3aa5..63dea7e` | approve with notes (notes applied) | n/a |
| 2 | `web-remote-platform--task-2` | `63dea7e..6695bef` | approve (timing margin and byte copy applied) | `17572f6` |
| 3 | sequential | `09c5149..91211c0` | approve with changes (F3, F4, F6, F7, F9, F10 fixed; F1, F2 proven in Task 4) | n/a |
| 4 | sequential | `91211c0..aefde86` | not separately reviewed; covered by the whole-branch review | n/a |
| 5 | `web-remote-platform--task-5` | `63dea7e..620532c` | approve with notes (generator source fixed) | `91a81d9` |
| whole branch | n/a | `65d3aa5..aefde86` | approve; finding 1 (cancel race in `traceStream`) fixed in `880d152` | n/a |

Notes for verify:
- The regression test added in `880d152` ("a cancel while a read is pending") also passes without the fix, so it does not prove the race; the fix is a guard only.
- Task 4's stream span arrives at the fake ingest either nested in the root or as its own transaction with `sentry.parent_span_already_sent`; the test accepts both.
- `plan.md` still lists the `TODO(task 3)` note as history.

---

## Next step

Run `/opsx-verify`.

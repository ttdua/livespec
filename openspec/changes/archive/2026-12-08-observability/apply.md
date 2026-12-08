# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `observability`
**Iteration**: `1`
**Applied at**: `2026-12-07 23:23`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.observability`
- **Worktree branch**: `observability`
- **Feature branch**: `change/observability`
- **Base branch**: `main`

---

## Commits

- **Range**: `b659465..<this receipt commit>` (product and plan commits `b659465..753cc67`, then this receipt)
- **Count**: `22` (21 before this receipt, plus the receipt)

---

## Tasks

- **Completed**: `29 of 29` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Contract deviations

- Binary size/start-time budget (spec requirement "Binary budget"): removed. The user never approved the issue's 10% criterion and dropped it during apply (2026-12-07). `bytecode: true` compile stays because it improves start time; measurements are informational (see Measurements).
- `createForwardingLogger(file, api, { logs, level })`: gained `level`, because `FileLogger` does not expose its level (Task 2, internal).
- `createWebTelemetry(api, settings)`, `createPropagator(api)`: extra factories used by the composition root (Task 2, internal).
- `daemonInitOptions` / `browserInitOptions`: `traceLifecycle: "static"`, because `@sentry/core` 11 defaults to `"stream"`, which sends no transaction and skips `beforeSendTransaction` (spans would leave unscrubbed). User approved (Task 3).
- `createHandle`: exports `ResolveOptions`; span status taken from `Response.status`. `hooks.server.ts` imports `routes/telemetry.remote.ts` so SvelteKit emits its endpoint (Task 3, internal).
- `apps/web/vite.config.ts`: `bytecode: true` (user decision); official `sentrySvelteKit({ autoUploadSourceMaps: false, autoInstrument: false })` plugin, so the Kit 3 browser tracing variant is used (the default `$app/stores` variant threw `app_stores_removed`). `@sentry/sveltekit@11.23.0` is now an exact apps/web devDependency. The temporary `@opentelemetry/api` devDependency (user-approved in Task 3) was removed again because the plugin re-exports it (Task 7).
- `reportServerError` (`request.ts`): `handleError` captures and also logs unexpected server errors (`unexpected server error` with `{ status, route, message }`) through the `Logger` (Task 7, internal).
- pi-acp `telemetry::init` returns its own `Guard` instead of `sentry::ClientInitGuard`. Transactions are scrubbed in a wrapping transport, because sentry 0.49.6 has no `before_send_transaction`. Options come from `apply_defaults` with the settings re-applied, so `SENTRY_*` and `SSL_VERIFY` in the environment have no effect. Workspace `rust-version` is raised 1.88 → 1.89 (sentry MSRV). TLS uses rustls with aws-lc-rs, verified with the release `cross` builds for both musl targets (Task 6, internal).
- pi-acp `TurnTrace`: `Drop` finishes the transaction with `internal_error`. A panicked turn now answers JSON-RPC `-32603` (before, the request hung). The baseline pi-acp spec is silent on this; recorded here as a ruling, with no spec delta (Task 6).
- Composition and browser start: a failing SDK start degrades to no telemetry (one `err` line in the daemon; `startBrowserTelemetry` resolves `false`). `DaemonTelemetry.close()` never rejects (final-review fix).

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `b659465..215bf3b` | approved after 1 fix round | n/a |
| 2 | sequential | `2680142..9f3ccc9` | approved | n/a |
| 3 | sequential | `1c30114..2fbd053` | approved (after user decisions on the budget block) | n/a |
| 4 | sequential | `0acd284..7d9f869` | approved | n/a |
| 5 | sequential | `5d31e39..b0236e6` | approved | n/a |
| 6 | sequential | `cea78ce..6e0190e` | approved after 1 fix round | n/a |
| 7 | sequential | `ba9b675a..7921d3f` (+ plan `5978f9c`) | approved | n/a |
| final | sequential | `ae1e6a9..753cc67` | whole-branch review "with fixes", then fix wave approved | n/a |

---

## Verification evidence (this iteration)

- `bun run check`: 723 pass, 0 fail, build done (run by the controller at `753cc67`).
- `cargo test -p pi-acp`: 195 pass, 0 fail. `cargo clippy -p pi-acp --all-targets -- -D warnings` and `cargo fmt --check` clean.
- `cross build --release --target {x86_64,aarch64}-unknown-linux-musl -p pi-acp` succeeded. Each binary answers `--version` in a `FROM scratch` image.
- Smoke against local Rustrak `vr-rustrak` (project `livespec-smoke`, dev server): the error event, the daemon `http.server` transaction and the browser pageload transaction share trace `f293a449b99c408984eac7ae8153740c`; log `1129cd5e-155d-453b-8415-789288f39580` carries the same trace id; no `app_stores_removed` issue.
- Measurements (information only): baseline `90,464,514 B / 50 ms`; after `99,645,186 B / 29 ms` (`baseline.json`, `measure-task3.json`, `measure-after.json`).

## Known limits and follow-ups

- Daemon → pi-acp: the spawn env (`piAcpEnv`) and `_meta` propagation (`propagator.inject`) exist and are tested on both sides, but there is no consumer yet: the session pool change wires them. The pi-acp half is verified by the real-binary tests against a fake ingest.
- Pre-existing bugs found and tracked: #77 (remote `command`/`form` POST → 403 in the compiled binary; the e2e test uses `LIVESPEC_ORIGIN`) and #80 (dev server 500 when the data directory does not exist).
- Deferred minors (triaged "later" by the final review): scrub `walk` flag readability; Date/Map scrubbing; `logger.test` temp-dir leak; shared error-status constant; span status for returned 5xx; `transformPageChunk` on non-HTML responses; `bundle.test` build ordering; `reportServerError` casts; enforce-after-`apply_defaults` env test; synchronous-throw edge in `DaemonTelemetry.close`.
- Local machine: rustup toolchain `stable-x86_64-unknown-linux-gnu` was installed for `cross`. Remove it with `rustup toolchain remove stable-x86_64-unknown-linux-gnu` if it is not wanted.

---

## Next step

Run `/opsx-verify`.

# Verification Report

> Written by the verify artifact after apply completes, to confirm that the implementation matches the specs, design and tasks. Run with the worktree as the working directory. Overwritten on every run.

**Change**: `daemon-open-access`
**Verified at**: `2026-12-08 16:03`
**Iteration**: `1`
**Verifier**: parent session (fresh test run and the checks below), with independent evidence collected by `superspec.verifier` (read-only) in this invocation

---

## 1. Structural Validation (`openspec validate daemon-open-access`)

- [x] The command passes for this change

**Result**:

```text
$ openspec validate daemon-open-access   (cwd: worktree, exit 0)
Change 'daemon-open-access' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

`openspec instructions apply` progress: `{"total":24,"complete":24,"remaining":0}`. The verifier counted 24 `[x]` and 0 `[ ]`.

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

Note: task 7.3 is ticked as a record only. The Purpose lines of `openspec/specs/app-daemon/spec.md` and `openspec/specs/observability/spec.md` are applied at sync or archive (see WARNING 1).

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: evidence the baseline behaviour is gone (main spec, else git history)
- [x] RENAMED: not applicable (no RENAMED operations)

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| app-daemon › Loopback listener on a fixed port | ADDED | Pass | `apps/web/src/lib/server/daemon/listen.ts:1` `DEFAULT_PORT = 4317`; `:9` `options.port ?? DEFAULT_PORT`; `:14` `Port ${port} is already in use` |
| app-daemon › Browser launch with the app URL | ADDED | Pass | `apps/web/src/lib/server/daemon/daemon.ts:45` `appUrl`; `present(appUrl(...))` for a fresh start and a second launch |
| app-daemon › Command-line arguments | MODIFIED | Pass | No code change needed. The plain URL is printed via `appUrl`. Config comes through `@livespec/config` (unchanged). |
| app-daemon › Single instance | MODIFIED | Pass | `apps/web/src/lib/server/daemon/instance.ts`: `parseRecord` ignores extra keys, so an old `token` is tolerated; `record(port)` writes `{ pid, port }`; file mode 0600 |
| app-daemon › Host and Origin checks | MODIFIED | Pass | `apps/web/src/lib/server/daemon/guard.ts:25-35` exact host and origin sets; `:41-43` 403; `:46` health; `:47` exact `/mcp`; `:48-53` 307 to `http://127.0.0.1:<port><path><search>` for localhost GET/HEAD; `daemon.ts` sets the `127.0.0.1` origin before printing |
| app-daemon › Access token | REMOVED | Pass | A grep over `apps packages crates` finds no `tokenMatches`, `createToken`, `tokenedUrl`, `daemon/token`, `livespec_token` or cookie handling. `token.ts` and `tests/web/daemon/token.test.ts` are deleted. |
| app-daemon › Loopback listener with a free port | REMOVED | Pass | No `PREFERRED_PORTS`, `listenPreferred` or `OS_ASSIGNED_PORT` remains; `listen.ts` binds once |
| app-daemon › Browser launch | REMOVED | Pass | No tokened URL is built anywhere (`daemon.ts` builds only `appUrl`) |
| observability › HTTP request spans | MODIFIED | Pass | Behaviour unchanged. The test example is now `/?q=SECRET` (`packages/telemetry/src/web.test.ts:52`). |
| observability › Scrubbing of secrets before send | ADDED | Pass | `packages/telemetry/src/scrub.ts:12-16` and `crates/pi-acp/src/scrub.rs:24-28` have no `t=` pattern; the other rules are unchanged; vector `keeps the t query parameter` at `packages/telemetry/src/scrub.vectors.json:4` |
| observability › Scrubbing before send | REMOVED | Pass | The `[?&;]t=` pattern is gone from both runtimes (grep is empty) |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command**: `bun run check` (cwd: worktree): typecheck, lint, format:check, `bun test` and build. Also `cargo test -p pi-acp`.
**Result**:
- `bun run check`: exit 0, with 1917 pass, 0 fail and 0 skip across 221 files.
- `cargo test -p pi-acp`: exit 0, with 195 passed and 0 failed.
- Skip-conditional executable tests ran and passed: `listens on 4317 by default`, `a busy default port is fatal`, `listens on loopback only`.

Scenarios under REMOVED requirements are skipped.

**app-daemon**

| Scenario | Test |
|---|---|
| Requested port is used | `tests/web/executable.test.ts` "serves on the requested port" |
| Invalid arguments are refused | `executable.test.ts` "invalid arguments (%s) exit with 2" |
| Port from config.toml | `executable.test.ts` "takes the port from config.toml" |
| Port from the environment in use is fatal | `executable.test.ts` "a port from the environment that is in use is fatal" |
| Invalid config.toml stops start-up | `executable.test.ts` "an invalid config.toml stops start-up" |
| Second launch reuses the running instance | `tests/web/daemon/daemon.test.ts:153`; `executable.test.ts:368` |
| Stale instance file is replaced | `instance.test.ts:74`, `:81`; `executable.test.ts:404` |
| Instance file is private | `instance.test.ts:32` (0600) |
| Instance file holds no token | `executable.test.ts:424` |
| Instance file from an older version | `instance.test.ts:66`; `executable.test.ts:430` |
| Second launch with --no-open or --port | `daemon.test.ts` "running instance with open=false port=9 prints URL"; `executable.test.ts` "a second launch ignores LIVESPEC_PORT" |
| Launch during another instance's start-up | `instance.test.ts:93`, `:110` |
| Default port | `listen.test.ts:21`; `executable.test.ts:245` |
| Default port in use is fatal | `listen.test.ts:28`; `daemon.test.ts:203`; `executable.test.ts:250` |
| Requested port in use is fatal | `listen.test.ts:34`; `executable.test.ts:260` |
| Not reachable on other interfaces | `executable.test.ts:455` |
| Foreign Origin is refused | `guard.test.ts:42`; `executable.test.ts:344` |
| Rebound Host is refused | `guard.test.ts:52`; `executable.test.ts:362` |
| Opaque Origin is refused | `guard.test.ts:42` |
| Request without Origin passes | `guard.test.ts:25`; `executable.test.ts:316` |
| Old tokened link is served | `guard.test.ts:35`; `executable.test.ts:323` |
| Same-origin request passes | `guard.test.ts:42` |
| Same-origin POST passes the application's CSRF check | `executable.test.ts:348` |
| localhost page load is redirected to 127.0.0.1 | `guard.test.ts:68`; `executable.test.ts:330` |
| localhost HEAD is redirected | `guard.test.ts:68` |
| Redirect stays on the loopback origin | `guard.test.ts:79` |
| localhost on another port is refused | `guard.test.ts:52` |
| localhost Origin passes the check | `guard.test.ts` "localhost Origin passes the check" |
| MCP GET on localhost is not redirected | `guard.test.ts:96`; `executable.test.ts:502` (asserts `/ 40[15] /`) |
| Non-GET request on localhost is not redirected | `guard.test.ts:123` |
| Health route on localhost | `guard.test.ts:85`; `executable.test.ts:337` |
| MCP endpoint keeps the Host and Origin checks | `guard.test.ts` "MCP keeps the Host and Origin checks"; `executable.test.ts:502` |
| MCP endpoint is served through the guard | `executable.test.ts:502`; `tests/web/mcp-route.test.ts` "Listing over MCP" (via `serveMcp`) |
| Application sees the loopback origin | `daemon.test.ts:133` |
| Second launch does not set an origin | `daemon.test.ts:140` |
| Browser is opened with the app URL | `daemon.test.ts:110`; `executable.test.ts:412` |
| Failed browser launch is not fatal | `executable.test.ts:446`; `browser.test.ts` |
| No browser with --no-open | `daemon.test.ts:126` |

**observability**

| Scenario | Test |
|---|---|
| Remote function error is captured on the request span | `tests/web/telemetry/remote-error.test.ts` |
| Query string never recorded | `packages/telemetry/src/web.test.ts:52` |
| Request without trace headers | `web.test.ts` "falls back to the path and records the status on a new trace" |
| URL query parameter t is kept | vector `keeps the t query parameter` (`scrub.test.ts` loop; `scrub.rs` `event_vectors_pass`) |
| Forge token is removed | vectors `filters forge token shapes in strings` and `filters set-cookie and secret-like keys` (input holds `extra.forgeToken`) |
| Cookies and authorization are removed | vector `filters cookie and authorization headers` |
| Prompt and file contents are removed | vector `filters content keys` and the log vector |
| Shared vectors | `scrub.test.ts:8` loop; `crates/pi-acp/src/scrub.rs` `event_vectors_pass` / `log_vectors_pass` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code: the guard order, 307, POST on localhost not redirected, the deleted `token.ts`, the fixed port, the instance file, `appUrl`, the `serveMcp` helper, the scrubber and the GET convention in `AGENTS.md`.
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md (`none`), match the code:

| Contract | Result | Compared with |
|---|---|---|
| `guard` options | matched | `guard.ts:37` `guard({ port, handler })` |
| `MCP_PATH` | matched | `guard.ts` `MCP_PATH = "/mcp"` |
| `token.ts` removed | matched | file absent |
| `DEFAULT_PORT` | matched | `listen.ts:1` |
| `listen` | matched | `listen.ts:7-16` |
| `InstanceResult` | matched | `instance.ts` (`record(port)`, `running` without a token) |
| Instance file format | matched | `instance.ts` `record` writes `{ pid, port }`; `executable.test.ts:424` checks the keys |
| `appUrl` | matched | `daemon.ts:45` |
| `serveMcp` | matched | `apps/web/src/lib/server/mcp/serve.ts:5` |
| App URL | matched | `executable.test.ts:412` `^http://127\.0\.0\.1:\d+/$` |
| `[server] port` / `--port` / `LIVESPEC_PORT` semantics | matched | `listen.ts` with `executable.test.ts` busy-default and config tests |

**Drift warnings** (non-blocking): none.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` is empty, exit 0)

**Commit range**: `b471e19..bae6372` (16 commits; the code range from apply is `b471e19..ca68581`, plus the receipt commit `bae6372`)

---

## Issues

**CRITICAL**: none.

**WARNING**
1. The Purpose lines of the main specs still mention the per-run token (`openspec/specs/app-daemon/spec.md:5`) and URL-token scrubbing (`openspec/specs/observability/spec.md:5`). A delta spec cannot carry them. Recommendation: in `/opsx-archive` (or `/opsx-sync`), after syncing, edit both Purpose lines as task 7.3 records.

**SUGGESTION**
1. `docs/design/workbench/04-change-briefs.md` was edited by hand to match `scripts/design/briefs.ts`. Recommendation: run `bun scripts/design/update-bodies.ts` once with GitHub access, and confirm there is no diff.
2. `tests/web/telemetry/{bundle,remote-error}.test.ts` use `freePort()` without the retry that `executable.test.ts` has. Recommendation: if these tests flake on "already in use", share the retry helper.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting that the main-spec Purpose lines must be updated at sync or archive (WARNING 1)
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` in the worktree to create the finalize artifact, then `/opsx-archive`, which applies the Purpose-line edits.

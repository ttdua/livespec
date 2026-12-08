# Daemon Open Access Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`specs/app-daemon/spec.md`, `specs/observability/spec.md`) and `design.md`.

**Goal:** Remove the browser token and cookie gate. The daemon is guarded only by `Host`/`Origin` checks that accept both loopback hosts, with `localhost` page loads redirected to `127.0.0.1`, and it listens on a fixed port.

**Architecture:**
- `guard.ts` becomes a pure Host/Origin filter with the health route and a 307 for `localhost` GET/HEAD.
- `listen.ts` binds one port.
- `daemon.ts` and `instance.ts` drop all token state and use one `appUrl(port)`.
- Both scrubbers lose the `t` rule through the shared vectors file.
- The `/mcp` route delegate moves into `serveMcp`, so it can be tested.

**Tech Stack:**
- Bun + TypeScript (SvelteKit 3 app, `bun test`)
- Rust (`crates/pi-acp`, `cargo test`)

## Global Constraints

- Bun only (`bun`/`bunx`), with exact versions. No new dependency.
- English for code, comments, docs and commits. Use `#lib` imports in `apps/web`.
- TDD: each task writes or changes the failing test first.
- Default port `4317`. The redirect status is `307`. The app origin is `http://127.0.0.1:<port>`.
- Accepted hosts are exactly `127.0.0.1:<port>` and `localhost:<port>`. Accepted origins are exactly `http://127.0.0.1:<port>` and `http://localhost:<port>`. `Origin: null` is refused.
- Health path `/_livespec/health`; MCP path `/mcp` (exact match).
- The gate is `bun run check`. For the Rust part, `cargo test -p pi-acp`.

## Review Focus

1. Path normalisation in the redirect: `GET //evil.com/x` on `localhost` must give `Location: http://127.0.0.1:<port>//evil.com/x`, never `http://evil.com/...`. Owner: Task 1 (test `redirect keeps the loopback origin`).
2. Host header case or trailing dot (`LOCALHOST:4317`, `localhost.:4317`, `127.0.0.1.:4317`): these are refused, because the match is exact. Owner: Task 1 (test `host` table).
3. Instance file from an older version that still holds `token` must stay a live instance, or a second launch would start a second server. Owner: Task 3 (test `older file with a token field is running`).
4. Executable tests must not depend on port 4317 being free. Owner: Task 5 (`spawnServer` injects a free `LIVESPEC_PORT` by default).
5. The query string with `t` must survive scrubbing unchanged in both runtimes, through the same vector. Owner: Task 6 (vector `keeps the t query parameter`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `guard` options | modified | `guard(options: { port: () => number; handler: FetchHandler }): FetchHandler` (the `token` option is removed) | no |
| `MCP_PATH` | modified | `export const MCP_PATH = "/mcp"`, still exported from `guard.ts`, used for the redirect exception | no |
| `token.ts` (`createToken`, `tokenMatches`) | removed | — | no |
| `DEFAULT_PORT` | new (replaces `PREFERRED_PORTS`) | `export const DEFAULT_PORT = 4317` in `listen.ts` | no |
| `listen` | modified | `listen<S>(options: { port: number \| undefined; serve: (port: number) => S }): S`; binds `options.port ?? DEFAULT_PORT` once; `EADDRINUSE` → `Error("Port <n> is already in use")` | no |
| `InstanceResult` | modified | `{ kind: "acquired"; record(port: number): Promise<void>; release(): Promise<void> } \| { kind: "running"; port: number }` | no |
| Instance file `instance.json` | modified | written as `{ "pid": number, "port": number \| null }`; an extra `token` key is ignored on read | yes (on-disk format read across versions) |
| `appUrl` | new | `const appUrl = (port: number): string => \`http://127.0.0.1:${port}/\`` in `daemon.ts` (module-private) | no |
| `serveMcp` | new | `export function serveMcp(event: { locals: { scope: Scope }; request: Request }): Promise<Response>` in `apps/web/src/lib/server/mcp/serve.ts` | no |
| App URL | modified | the printed and opened URL is `http://127.0.0.1:<port>/`, with no query | yes (user-visible) |
| `[server] port` / `--port` / `LIVESPEC_PORT` | modified (semantics) | when unset, the port is 4317 and there is no fallback; a busy port is fatal | yes |

---

## Task 1: Guard: Host/Origin only, localhost redirect — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `apps/web/src/lib/server/daemon/guard.ts`
- Delete: `apps/web/src/lib/server/daemon/token.ts`, `tests/web/daemon/token.test.ts`
- Test: `tests/web/daemon/guard.test.ts`

**Interfaces:**
- Produces: `guard({ port, handler })`, `HEALTH_PATH`, `MCP_PATH`, `FetchHandler` (unchanged type).

- [ ] **Step 1: Rewrite `tests/web/daemon/guard.test.ts`** (`setup()` builds `guard({ port: () => 4317, handler })`; `send(path, headers, method)` defaults to `host: 127.0.0.1:4317`). Write these tests:
  - `serves without any token or cookie`: `GET /` and `GET /_app/immutable/x.js` give 200, the handler is called twice, and there is no `set-cookie`.
  - `old tokened link is served`: `GET /?t=abc` gives 200 and no `set-cookie`.
  - `origin`:
    - `https://evil.example` and `null` give 403.
    - `http://127.0.0.1:4317`, `http://localhost:4317` and a missing Origin give 200.
    - `http://localhost:9999` gives 403.
  - `host`:
    - `evil.example:4317`, `localhost:9999`, `127.0.0.1.:4317`, `localhost.:4317`, `127.0.0.1:9999` and `LOCALHOST:4317` give 403, and the handler is never called.
    - `localhost:4317` POST gives 200.
  - `localhost page load is redirected`: `GET /changes?x=1` with host `localhost:4317` gives 307 and `location` `http://127.0.0.1:4317/changes?x=1`. `HEAD /x` gives 307 and `http://127.0.0.1:4317/x`. The handler is not called.
  - `redirect keeps the loopback origin`: `GET //evil.com/x` on `localhost:4317` gives `location` `http://127.0.0.1:4317//evil.com/x`.
  - `health on both hosts`: 200 `ok` on both hosts, and 403 for host `evil.example:4317`.
  - `MCP on localhost is not redirected`: `GET /mcp` and `POST /mcp` on `localhost:4317` reach the handler (200). `/mcp/x` GET on `localhost` gives 307.
  - `MCP keeps the Host and Origin checks`: Origin `https://evil.example` gives 403; host `evil.example` gives 403.
  - `POST on localhost passes through`: `POST /x` on host `localhost:4317` without Origin gives 200.
- [ ] **Step 2:** Run `bun test tests/web/daemon/guard.test.ts`. Expected: FAIL. The TypeScript call has no `token` option, and `/` gives 401.
- [ ] **Step 3: Rewrite `guard.ts`.**
  - Implement `guard({ port, handler })` in the design's order: Host → Origin → health → `/mcp` → `localhost` GET/HEAD → 307 to `` `http://127.0.0.1:${port}${url.pathname}${url.search}` `` → handler.
  - Add `isLoopbackHost(host, port)` and `isLoopbackOrigin(origin, port)` as exact string comparisons against both forms.
  - Remove the cookie, query and `UNAUTHORIZED` code.
- [ ] **Step 4:** Delete `token.ts` and `tests/web/daemon/token.test.ts`. Run `rg -n "daemon/token" apps tests`. Expected: no match outside `daemon.ts`, which Task 3 fixes.
- [ ] **Step 5:** Run `bun test tests/web/daemon/guard.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(daemon): guard by Host and Origin only, redirect localhost page loads`.

---

## Task 2: Fixed port listener — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `apps/web/src/lib/server/daemon/listen.ts`
- Test: `tests/web/daemon/listen.test.ts`

**Interfaces:**
- Produces: `DEFAULT_PORT`, `listen` (see Contracts).

- [ ] **Step 1: Rewrite `tests/web/daemon/listen.test.ts`.** Keep `fakeServe` and write these tests:
  - `DEFAULT_PORT is 4317`
  - `nothing busy: tries only 4317`
  - `4317 busy: throws naming 4317, tries nothing else`: expects `toThrow(/4317/)` and `tried` equal to `[4317]`
  - `requested port in use: throws naming the port, tries only that port` (kept)
  - `non-EADDRINUSE error is rethrown`: expects `toThrow("in use")` and `tried` equal to `[4317]`
- [ ] **Step 2:** Run `bun test tests/web/daemon/listen.test.ts`. Expected: FAIL, because `DEFAULT_PORT` is not exported.
- [ ] **Step 3:** In `listen.ts`:
  - Replace `PREFERRED_PORTS`, `listenPreferred` and `OS_ASSIGNED_PORT` with `DEFAULT_PORT`.
  - `listen` calls `listenRequested(options.port ?? DEFAULT_PORT, options.serve)`.
- [ ] **Step 4:** Run `bun test tests/web/daemon/listen.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(daemon): listen on one fixed port, default 4317`.

---

## Task 3: Daemon, instance file and plain URL — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Modify: `apps/web/src/lib/server/daemon/instance.ts`, `apps/web/src/lib/server/daemon/daemon.ts`
- Test: `tests/web/daemon/instance.test.ts`, `tests/web/daemon/daemon.test.ts`, `tests/web/daemon/browser.test.ts`

**Interfaces:**
- Consumes: `guard({ port, handler })` (Task 1); `listen`, `DEFAULT_PORT` (Task 2).
- Produces: `InstanceResult` without a token, and `record(port)`.

- [ ] **Step 1: Update `instance.test.ts`.**
  - A fresh file reads `{ pid: 1, port: null }`. After `record(4317)` it reads `{ pid: 1, port: 4317 }`.
  - The running result `toEqual({ kind: "running", port: 4317 })`.
  - Add `older file with a token field is running`: write `{ pid: 42, port: 4317, token: "T" }` with `isAlive` true and `probe` true. The result is `{ kind: "running", port: 4317 }`, and the file is unchanged.
  - Remove `token` from the other fixtures.
- [ ] **Step 2: Update `daemon.test.ts`.**
  - `URL_RE` becomes the exact string `http://127.0.0.1:4317/`.
  - `fresh start …`: the spawned URL is `http://127.0.0.1:4317/`. The instance file has no `token` key. The guarded `GET /` with host `127.0.0.1:4317` gives 200.
  - `open=false prints the app URL, no spawn`.
  - `fresh start sets the loopback origin before printing`: use the config port `4400` instead of the busy list; origins equal `["http://127.0.0.1:4400"]`.
  - Running-instance tests: the fixtures drop `token`; the expected URL is `http://127.0.0.1:4400/`.
  - Add `busy default port → exit 1 naming 4317`: `busy: [4317]`; `err` contains `4317`; exit is `[1]`; `serve` is `[4317]`; the instance file is removed.
  - Remove the `port === 0 ? 5555 : port` branch from `setup()`'s fake `serve`; the daemon never binds port 0 any more.
  - `guard uses the port returned by serve`: `serve` returns port 5555 for config port 5555. `GET /x` with host `127.0.0.1:5555` gives 200, and host `127.0.0.1:4317` gives 403.
- [ ] **Step 3:** In `browser.test.ts`, set `URL_UNDER_TEST = "http://127.0.0.1:4317/"`.
- [ ] **Step 4:** Run `bun test tests/web/daemon`. Expected: FAIL (type errors on `record` and `token`, and the URL assertions).
- [ ] **Step 5: Update `instance.ts`.**
  - `InstanceRecord` becomes `{ pid; port }`. The parser requires a numeric `pid` and a numeric or null `port`, and ignores other keys.
  - `record(port)` writes `{ pid, port }`. The initial lock file writes `{ pid, port: null }`.
- [ ] **Step 6: Update `daemon.ts`.**
  - Remove `createToken` and `tokenedUrl`. Add `appUrl(port)`.
  - `guard({ port: () => bound, handler: deps.handler })`; `instance.record(bound)`.
  - `reportRunning` and `serveFresh` call `present(appUrl(port), …)`. The listening line stays `Listening on ${appUrl(bound)}`.
- [ ] **Step 7:** Run `bun test tests/web/daemon && bun run typecheck`. Expected: PASS.
- [ ] **Step 8: Commit** `feat(daemon): plain app URL and an instance file without a token`.

---

## Task 4: MCP route delegate helper — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/server/mcp/serve.ts`
- Modify: `apps/web/src/routes/mcp/+server.ts`
- Test: `tests/web/mcp-route.test.ts`

**Interfaces:**
- Produces: `serveMcp` (see Contracts).

- [ ] **Step 1:** In `tests/web/mcp-route.test.ts`:
  - Import `serveMcp` from `../../apps/web/src/lib/server/mcp/serve.ts`. `resolve` becomes `(e) => serveMcp(e)`, and the inline delegate comment goes.
  - Add `GET through the route delegate answers 405`: build the same event with `method: "GET"`, then expect status 405 and `allow` equal to `POST`.
- [ ] **Step 2:** Run `bun test tests/web/mcp-route.test.ts`. Expected: FAIL, because the module is not found.
- [ ] **Step 3:** Create `serve.ts` with `serveMcp({ locals, request })`, which returns `locals.scope.resolve(McpHandlerToken)(request)`. It imports `../composition/tokens.ts` relatively, like other `lib/server` modules, so root `tsc` and `bun test` resolve it without `#lib`. In `+server.ts`, use `export const POST: RequestHandler = serveMcp`, and the same for `GET` and `DELETE`. Update the comment so it no longer mentions the browser cookie.
- [ ] **Step 4:** Run `bun test tests/web/mcp-route.test.ts && bun run typecheck`. Expected: PASS.
- [ ] **Step 5:** Mutation check, by hand. Change `serveMcp` to return `new Response(null, { status: 401 })`, run the test and confirm it fails, then revert.
- [ ] **Step 6: Commit** `refactor(mcp): route delegate in serveMcp, shared with its test`.

---

## Task 5: Executable end-to-end tests — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5, 5.6
**Difficulty:** Normal
**Blocked by:** Task 3, Task 4

**Files:**
- Test: `tests/web/executable.test.ts`, `tests/web/telemetry/bundle.test.ts`, `tests/web/telemetry/remote-error.test.ts`

**Interfaces:**
- Consumes: the plain URL and the fixed port (Task 3); `serveMcp` coverage (Task 4).

- [ ] **Step 1: Helpers in `executable.test.ts`.**
  - `Launch` gains `autoPort?: boolean` (default `true`). This is needed because a busy port is now fatal, and `freePort()` has a small race when test files run in parallel. When the auto-picked port is reported as `already in use`, `start()` retries once with a new free port.
  - Requests that need `Host: localhost:<port>` go through raw sockets to `127.0.0.1`. `fetch("http://localhost:…")` may resolve to `::1` first and miss the IPv4-only listener. `spawnServer` adds `LIVESPEC_PORT: String(freePort())` when `autoPort` is true and neither `args` contains `--port` nor `env` sets `LIVESPEC_PORT`.
  - Remove `tokenUrl` and `authed`. `start()` also returns `appUrl` (the printed line equal to `http://127.0.0.1:<port>/`, polled like the old `tokenUrl`).
  - Generalise `rawStatusLine` to `rawRequest(port, host, { method = "GET", path = "/_livespec/health" } = {})`, which returns the raw head (status line and headers) so `location` can be checked. Use it for every `localhost` request.
- [ ] **Step 2: Replace the token tests.**
  - `serves the app without a token`: `fetch(url)` gives 200, and there is no `set-cookie`.
  - `old tokened link is served`: `fetch(url + "?t=abc")` gives 200, with no `set-cookie`.
  - `localhost page load is redirected`: `rawRequest(port, "localhost:<port>", { path: "/x?y=1" })` contains `307` and `location: http://127.0.0.1:<port>/x?y=1`.
  - `health on localhost`: the status line has 200.
  - Remove the cookie from `refuses a foreign Origin`, `same-origin POST passes …` and `refuses a rebound Host`.
- [ ] **Step 3: Port tests.**
  - `listens on 4317 by default` (`test.skipIf(!canHold4317())`, `autoPort: false`): the port is 4317.
  - `a busy default port is fatal` (same skip): hold 4317, then `expectStartupFailure({ args: ["--no-open"], autoPort: false })`; stderr contains `4317`.
  - `takes the port from config.toml` uses `autoPort: false`. `output()` matches the line regex `^http://127\.0\.0\.1:<chosen>/$` (multiline, a separate line from `Listening on …`), and `browser.log` is absent.
- [ ] **Step 4: Instance and browser tests.**
  - The second-launch tests compare against the first instance's `appUrl`.
  - The stale-instance fixture drops `token`.
  - `opens the browser with the app URL` expects `^http://127\.0\.0\.1:\d+/$`.
  - Add `instance file holds no token`: parse `instance.json` while running; its keys are `["pid", "port"]`.
  - Add `instance file from an older version`: start A, then rewrite its `instance.json` as `{ pid, port, token: "x" }`. Launch B with `--no-open` on the same data dir. B prints `http://127.0.0.1:<port>/` and exits 0.
- [ ] **Step 5: MCP test.** Rename it to `MCP endpoint answers through the guard on both hosts`.
  - `POST /mcp` without auth gives 401 with `www-authenticate: Bearer`.
  - `rawRequest(port, "localhost:<port>", { method: "POST", path: "/mcp" })` gives 401, not 307.
  - `rawRequest(..., { method: "GET", path: "/mcp" })` has no 307.
  - A foreign Origin gives 403.
  - Comment: nothing in the executable issues session tokens yet, and `tests/web/mcp-route.test.ts` covers the authenticated delegate.
- [ ] **Step 6: Telemetry executable tests.**
  - `bundle.test.ts` and `remote-error.test.ts` add `LIVESPEC_PORT: String(freePort())` (a local helper, the same as in `executable.test.ts`).
  - Drop `TOKEN_URL`, the 303 redeem and the cookie, and fetch the `Listening on` base directly.
  - Drop the token-not-in-envelopes assertions in `remote-error.test.ts`.
- [ ] **Step 7:** Run `bun test tests/web/executable.test.ts tests/web/telemetry`. Expected: PASS.
- [ ] **Step 8: Commit** `test(web): executable tests without the browser token`.

---

## Task 6: Telemetry scrubbing without the URL token — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/telemetry/src/scrub.vectors.json`, `packages/telemetry/src/scrub.ts`, `crates/pi-acp/src/scrub.rs`, `crates/pi-acp/src/telemetry.rs`
- Test: `packages/telemetry/src/scrub.test.ts`, `packages/telemetry/src/web.test.ts`

- [ ] **Step 1: Update the vectors.**
  - The first vector becomes `keeps the t query parameter`. The input has `request.url` `http://127.0.0.1:4317/path?t=abc&x=1` and a breadcrumb URL `http://127.0.0.1:4317/?a=1&t=abc#h`. The expected value equals the input.
  - In `walks nested arrays`, the value becomes `GET /x failed` in both input and expected.
  - In the log vector, the route becomes `/x?q=1` in both.
  - In `removes request … query_string`, `query_string` becomes `q=1`.
- [ ] **Step 2:** Run `bun test packages/telemetry && cargo test -p pi-acp scrub`. Expected: both fail on `keeps the t query parameter`.
- [ ] **Step 3:** Remove the `[?&;]t=` entry from `STRING_PATTERNS` in `scrub.ts`, and the matching entry at `crates/pi-acp/src/scrub.rs:29`.
- [ ] **Step 4: Adjust the remaining tests.**
  - `scrub.test.ts` "does not mutate input" uses `url: "/?q=S"`.
  - `web.test.ts` "query string never reaches recorded data" uses `/?q=SECRET`.
  - In `scrub.rs`, `scrubbing_is_idempotent` uses `{"msg": "ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8", "token": "x"}`.
  - In the `telemetry.rs` transport test, the `url` extra is `"push ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"`, with the expected value `"push [Filtered]"`.
- [ ] **Step 5:** Run `bun test packages/telemetry && cargo test -p pi-acp`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(telemetry): stop treating the t query parameter as secret`.

---

## Task 7: Docs, convention and main-spec Purpose lines — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `docs/design/workbench/00-overview.md`, `docs/design/workbench/10-user-and-web-ui.md`, `docs/design/workbench/04-change-briefs.md` (generated, edited by hand to match), `scripts/design/briefs.ts` (source of the briefs), `docs/design/workbench/03-change-breakdown.md`, `docs/design/workbench/03-change-breakdown.json`, `docs/design/workbench/30-platform.md`, `AGENTS.md`

- [ ] **Step 1:** In `00-overview.md`:
  - The D11 row becomes `| D11 | Single user on loopback; \`Host\`/\`Origin\` checks only; no browser token. | Blocks foreign web pages; restarts, bookmarks and non-browser clients keep working. |`.
  - The daemon line becomes `opens http://127.0.0.1:<port>/`.
- [ ] **Step 2:** In `10-user-and-web-ui.md` › Opening the app, the first bullet reads: `livespec` starts the background app and opens the browser at `http://127.0.0.1:<port>/` (port 4317 unless configured; `localhost` works too). If the app is already running, the command opens a new tab on that instance.
- [ ] **Step 3:** Make the same edits in `scripts/design/briefs.ts` (lines 97, 98, 103, 200 and 208) and in `04-change-briefs.md` (lines 177, 178, 184, 457 and 470):
  - The free-port line becomes `Fixed port (default 4317, configurable); a port in use is fatal; bind \`127.0.0.1\` only.`
  - The token line becomes `` `Host` and `Origin` checks on every request (loopback only); no browser token (D11). ``
  - The 401 criterion becomes `A request with a foreign \`Host\` or \`Origin\` (or \`Origin: null\`) is refused with 403.`
  - The scrubbing line drops `URL token \`?t=\`,`. Do the same in `30-platform.md` line 344.
  - The criterion `never contains the URL token or a forge token` becomes `never contains a forge token, cookie or authorization value`.
  - In `03-change-breakdown.md` line 51 and `03-change-breakdown.json` line 19, replace `URL token, Host/Origin checks` with `Host/Origin checks`.
- [ ] **Step 4:** In `AGENTS.md` › Conventions, add: `- GET requests never have side effects; mutations go through SvelteKit \`command\`/\`form\` (POST).`
- [ ] **Step 5:** Nothing to write for 7.3 now. Task 7.3 itself is the record, and `/opsx-sync` or archive applies the Purpose-line edits it names.
- [ ] **Step 6:** Run `rg -n "URL token|\?t=|livespec_token|tokened|createToken" docs apps packages crates tests scripts AGENTS.md`. Expected: no match, except the `?t=abc` and `t=abc` assertions in tests and the vector `keeps the t query parameter`.
- [ ] **Step 7:** Run `bun run check`. Expected: PASS.
- [ ] **Step 8: Commit** `docs: D11 open access on loopback, GET convention`.

---

## Scenario → test

**app-daemon**
- Command-line arguments:
  - Requested port is used → `executable.test.ts` "serves on the requested port"
  - Invalid arguments are refused → `executable.test.ts` "invalid arguments (%s) exit with 2"
  - Port from config.toml → `executable.test.ts` "takes the port from config.toml"
  - Port from the environment in use is fatal → `executable.test.ts` "a port from the environment that is in use is fatal"
  - Invalid config.toml stops start-up → `executable.test.ts` "an invalid config.toml stops start-up"
- Single instance:
  - Second launch reuses the running instance → `executable.test.ts` "second launch reuses the running instance"; `daemon.test.ts` "running instance: no serve, open its URL, exit 0"
  - Stale instance file is replaced → `executable.test.ts` "replaces a stale instance file"; `instance.test.ts` "dead pid is taken over"
  - Instance file is private → `instance.test.ts` "empty dir acquires, records and releases" (mode 0600)
  - Instance file holds no token → `executable.test.ts` "instance file holds no token"; `instance.test.ts` "empty dir acquires, records and releases"
  - Instance file from an older version → `executable.test.ts` "instance file from an older version"; `instance.test.ts` "older file with a token field is running"
  - Second launch with --no-open or --port → `daemon.test.ts` "running instance with open=false port=9 prints URL"; `executable.test.ts` "a second launch ignores LIVESPEC_PORT"
  - Launch during another instance's start-up → `instance.test.ts` "starting instance polls until it has a port" / "… exhausts the budget"
- Loopback listener on a fixed port:
  - Default port → `listen.test.ts` "nothing busy: tries only 4317"; `executable.test.ts` "listens on 4317 by default"
  - Default port in use is fatal → `listen.test.ts` "4317 busy: throws naming 4317…"; `daemon.test.ts` "busy default port → exit 1 naming 4317"; `executable.test.ts` "a busy default port is fatal"
  - Requested port in use is fatal → `listen.test.ts` "requested port in use…"; `executable.test.ts` "fails when the requested port is taken"
  - Not reachable on other interfaces → `executable.test.ts` "listens on loopback only"
- Host and Origin checks:
  - Foreign Origin is refused → `guard.test.ts` "origin"; `executable.test.ts` "refuses a foreign Origin"
  - Rebound Host is refused → `guard.test.ts` "host"; `executable.test.ts` "refuses a rebound Host"
  - Opaque Origin is refused → `guard.test.ts` "origin"
  - Request without Origin passes → `guard.test.ts` "serves without any token or cookie"; `executable.test.ts` "serves the app without a token"
  - Old tokened link is served → `guard.test.ts` "old tokened link is served"; `executable.test.ts` "old tokened link is served"
  - Same-origin request passes → `guard.test.ts` "origin"
  - Same-origin POST passes the application's CSRF check → `executable.test.ts` "same-origin POST passes the application's CSRF check"
  - localhost page load is redirected to 127.0.0.1 → `guard.test.ts` "localhost page load is redirected"; `executable.test.ts` "localhost page load is redirected"
  - localhost HEAD is redirected → `guard.test.ts` "localhost page load is redirected"
  - Redirect stays on the loopback origin → `guard.test.ts` "redirect keeps the loopback origin"
  - localhost on another port is refused → `guard.test.ts` "host"
  - localhost Origin passes the check → `guard.test.ts` "origin" and "MCP on localhost is not redirected"
  - MCP GET on localhost is not redirected → `guard.test.ts` "MCP on localhost is not redirected"; `executable.test.ts` "MCP endpoint answers through the guard on both hosts"
  - Non-GET request on localhost is not redirected → `guard.test.ts` "POST on localhost passes through"
  - Health route on localhost → `guard.test.ts` "health on both hosts"; `executable.test.ts` "health on localhost"
  - MCP endpoint keeps the Host and Origin checks → `guard.test.ts` "MCP keeps the Host and Origin checks"; `executable.test.ts` "MCP endpoint answers through the guard on both hosts"
  - MCP endpoint is served through the guard → `executable.test.ts` "MCP endpoint answers through the guard on both hosts"; `mcp-route.test.ts` "Listing over MCP"
  - Application sees the loopback origin → `daemon.test.ts` "fresh start sets the loopback origin before printing"
  - Second launch does not set an origin → `daemon.test.ts` "second launch does not set the origin"
- Browser launch with the app URL:
  - Browser is opened with the app URL → `daemon.test.ts` "fresh start listens, records, opens browser"; `executable.test.ts` "opens the browser with the app URL"
  - Failed browser launch is not fatal → `executable.test.ts` "a failed browser launch is not fatal"; `browser.test.ts` "error event logs once…"
  - No browser with --no-open → `daemon.test.ts` "open=false prints the app URL, no spawn"

**observability**
- HTTP request spans:
  - Remote function error is captured on the request span → `tests/web/telemetry/remote-error.test.ts`
  - Query string never recorded → `web.test.ts` "query string never reaches recorded data"
  - Request without trace headers → `web.test.ts` "falls back to the path and records the status on a new trace"
- Scrubbing of secrets before send:
  - URL query parameter t is kept → vector "keeps the t query parameter" (`scrub.test.ts` and `scrub.rs` vector tests)
  - Forge token is removed → vectors "filters forge token shapes in strings" and "filters set-cookie and secret-like keys"
  - Cookies and authorization are removed → vector "filters cookie and authorization headers"
  - Prompt and file contents are removed → vectors "filters content keys" and the log vector
  - Shared vectors → `scrub.test.ts` vector loop and `scrub.rs` `event_vectors_pass` / `log_vectors_pass`

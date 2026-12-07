# app-daemon Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`specs/app-daemon/spec.md`, `specs/adapter-bun-fork/spec.md`) and `design.md`.

**Goal:** Replace the placeholder entry of `apps/web` with the `livespec` daemon entry: argv, data dir, single instance, loopback listener, token + Host/Origin guard, detached browser launch, ordered shutdown hooks.

**Architecture:** One small module per responsibility under `apps/web/src/lib/server/daemon/`, each taking its side effects (filesystem root, `serve`, `spawn`, `isAlive`, `probe`, `exit`, `log`) as parameters. `daemon.ts` composes them; `apps/web/src/main.ts` only wires real effects. Every request goes through `guard(handler)`; the adapter's native `routes` are not passed to `Bun.serve` (design decision 2).

**Tech Stack:** Bun 1.4.5 (`Bun.serve`, `bun:test`), Node built-ins (`node:util` `parseArgs`, `node:fs/promises`, `node:child_process`, `node:crypto`, `node:os`), TypeScript, SvelteKit through `@livespec/adapter-bun`. No new dependencies.

## Global Constraints

- Bun only; no new dependencies; exact versions unchanged.
- Imports inside `apps/web/src` use `#lib/...` (never `$lib`); tests import by relative path as `tests/web/entry-units.test.ts` does.
- Listen on `127.0.0.1` only. Preferred port `4317`, then `4318`–`4326`, then `0`.
- Cookie `livespec_token_<port>`: `HttpOnly; SameSite=Strict; Path=/`. Token ≥ 128 bits (32 random bytes, base64url).
- First stdout line of a serving instance: `Listening on http://127.0.0.1:<port>/`.
- Exit codes: 0 normal stop and second launch; 1 second signal during shutdown and fatal start-up errors; 2 usage errors.
- Data dir mode `0700`; `instance.json` mode `0600`.
- English for code, comments, commits. `bun run check` must pass at the end.
- Follow `coding-standards`; no god functions: `runDaemon` delegates each step to a unit.

## Review Focus

- `Host` header with a different case or a trailing dot (`127.0.0.1.:4317`) → refused 403 (exact string compare); test in Task 2.
- `?t=` present twice or empty → treated as no valid token (401), never a cookie; test in Task 2.
- `instance.json` that is empty or not JSON (crash mid-write) → treated as stale and replaced; test in Task 5.
- Browser command that exits non-zero after the server is up (e.g. `xdg-open` with no desktop) → logged once, server keeps answering; test in Task 4 and Task 7.
- A shutdown hook that never resolves → the second signal still exits 1 at once; test in Task 3.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| CLI `livespec` | modified | `livespec [--no-open] [--port <1-65535>]`; replaces env `LIVESPEC_PORT` (no longer read) | yes |
| env `LIVESPEC_DATA_DIR` | new | absolute path; overrides the data dir | yes |
| env `LIVESPEC_BROWSER` | new | executable path/name run as `<cmd> <url>` instead of `open`/`xdg-open` | yes |
| file `instance.json` | new | `{ "pid": number, "port": number \| null, "token": string }`, mode 0600, in the data dir | no |
| `DaemonArgs` | new | `{ open: boolean; port: number \| undefined }` | no |
| `UsageError` | new | `class UsageError extends Error { readonly exitCode = 2 }` | no |
| `parseDaemonArgs` | new | `(argv: readonly string[]) => DaemonArgs`, throws `UsageError` | no |
| `resolveDataDir` | new | `(env: Record<string, string \| undefined>, platform: NodeJS.Platform, home: string) => string` | no |
| `ensureDataDir` | new | `(dir: string) => Promise<void>` (mkdir recursive, chmod 0700) | no |
| `createToken` | new | `() => string` | no |
| `tokenMatches` | new | `(expected: string, given: string \| null \| undefined) => boolean` | no |
| `FetchHandler` | new | `(request: Request, server: Bun.Server<undefined>) => Response \| Promise<Response>` | no |
| `guard` | new | `(options: { port: () => number; token: string; handler: FetchHandler }) => FetchHandler` | no |
| `HEALTH_PATH` | new | `"/_livespec/health"` | no |
| `onShutdown` | new | `(name: string, hook: () => void \| Promise<void>) => void`; throws after shutdown began; exported from `#lib/server/daemon/shutdown.ts` for later modules | yes |
| `createShutdown` | new (replaces `lib/server/shutdown.ts`) | `(deps: { server: { stop(force?: boolean): Promise<void> }; hooks: ShutdownRegistry; cleanup: () => Promise<void>; exit: (code: number) => void; log: (message: string) => void; drainMs?: number }) => (reason: "SIGINT" \| "SIGTERM") => Promise<void>` | no |
| `ShutdownRegistry` | new | `{ add(name, hook): void; run(log): Promise<void>; close(): void }`; `createRegistry(): ShutdownRegistry`; module default instance backs `onShutdown` | no |
| `listen` | new | `<S extends { port?: number \| undefined }>(options: { port: number \| undefined; serve: (port: number) => S }) => S` (the caller closes over `fetch`; generic so tests pass plain fakes); `PREFERRED_PORTS = [4317..4326]` | no |
| `openBrowser` | new | `(url: string, deps: { platform: NodeJS.Platform; env: Record<string, string \| undefined>; spawn: Spawner; log: (m: string) => void }) => void`; `Spawner = (cmd: string, args: string[]) => { on(event: "error", cb: (e: Error) => void): void; on(event: "exit", cb: (code: number \| null) => void): void; unref(): void }` | no |
| `InstanceLock` | new | `acquireInstance(deps: { dir: string; pid: number; isAlive: (pid: number) => boolean; probe: (port: number) => Promise<boolean>; waitMs?: number; sleep?: (ms: number) => Promise<void>; now?: () => number }) => Promise<{ kind: "acquired"; record(port: number, token: string): Promise<void>; release(): Promise<void> } \| { kind: "running"; port: number; token: string }>` | no |
| `runDaemon` | new | `(deps: DaemonDeps) => Promise<void>` where `DaemonDeps = { argv; env; platform; home; pid; handler: FetchHandler; serve: (port: number, fetch: FetchHandler) => Bun.Server<undefined>; spawn: Spawner; isAlive; probe; exit; out: (m: string) => void; err: (m: string) => void; onSignal: (sig: "SIGINT" \| "SIGTERM", cb: () => void) => void; registry?: ShutdownRegistry; instanceWaitMs?: number }` | no |
| `apps/web/src/main.ts` default export | modified | `Entry` that calls `runDaemon` with real effects | no |

Deviation (internal): `now` dep added for an elapsed-time budget — review finding M1. `removeStaleLock` and `releaseTakeoverLock` are also exported from `instance.ts`, `@internal` for tests. `DaemonDeps` also gets optional `registry` (default: the registry behind `onShutdown`, exported `@internal` as `defaultRegistry`) and test-only `instanceWaitMs` (passed to `acquireInstance` as `waitMs`).

---

## Task 1: Arguments and data directory — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/server/daemon/args.ts`, `apps/web/src/lib/server/daemon/data-dir.ts`
- Test: `tests/web/daemon/args.test.ts`, `tests/web/daemon/data-dir.test.ts`

**Interfaces:** Produces `DaemonArgs`, `UsageError`, `parseDaemonArgs`, `resolveDataDir`, `ensureDataDir` (see Contracts).

- [ ] **Step 1: Write failing tests** in `args.test.ts`: `[]` → `{ open: true, port: undefined }`; `["--no-open", "--port", "5000"]` → `{ open: false, port: 5000 }`; `--port=5000` accepted; `test.each(["0", "70000", "abc", "1.5", ""])` → throws `UsageError` with `exitCode === 2` and message containing `--port`; `["--bogus"]` → `UsageError` whose message contains `--bogus`; a positional argument → `UsageError`.
- [ ] **Step 2:** `bun test tests/web/daemon/args.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `parseDaemonArgs` with `parseArgs({ args, options: { "no-open": { type: "boolean" }, port: { type: "string" } }, strict: true, allowPositionals: false })`, mapping its errors to `UsageError`.
- [ ] **Step 4: Write failing tests** in `data-dir.test.ts`: env override wins; `("darwin", "/Users/u")` → `/Users/u/Library/Application Support/livespec`; `("linux", "/home/u")` → `/home/u/.local/share/livespec`; Linux with `XDG_DATA_HOME=/x` → `/x/livespec`; empty `XDG_DATA_HOME` ignored; `ensureDataDir` on a missing nested temp path creates it and `stat().mode & 0o777 === 0o700`.
- [ ] **Step 5:** Implement `resolveDataDir` and `ensureDataDir` (`mkdir({ recursive: true, mode: 0o700 })` then `chmod(dir, 0o700)`); run both test files → PASS.
- [ ] **Step 6:** Commit `feat(app-daemon): parse argv and resolve the app data dir`.

---

## Task 2: Token and request guard — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/server/daemon/token.ts`, `apps/web/src/lib/server/daemon/guard.ts`
- Test: `tests/web/daemon/token.test.ts`, `tests/web/daemon/guard.test.ts`

**Interfaces:** Produces `createToken`, `tokenMatches`, `FetchHandler`, `guard`, `HEALTH_PATH`.

- [ ] **Step 1: Write failing tests** in `token.test.ts`: `createToken()` matches `/^[A-Za-z0-9_-]{43}$/` and two calls differ; `tokenMatches(t, t)` true; different token, different length, `null`, `undefined`, `""` false.
- [ ] **Step 2:** Implement with `crypto.randomBytes(32).toString("base64url")` and `timingSafeEqual` after a length check; run → PASS.
- [ ] **Step 3: Write failing tests** in `guard.test.ts`, with port `4317`, a fixed token `T`, and a recording inner handler returning `200 "app"`. Helper `req(path, headers)` builds `http://127.0.0.1:4317<path>` with `host: 127.0.0.1:4317` by default:
  - no cookie, no `t` on `/` and on `/_app/immutable/x.js` → 401, inner not called;
  - `/changes?x=1&t=T` → 303, `location === "/changes?x=1"`, `set-cookie` contains `livespec_token_4317=T`, `HttpOnly`, `SameSite=Strict`, `Path=/`; inner not called;
  - `/?t=T` → `location === "/"`;
  - cookie `livespec_token_4317=T` → inner called, 200; cookie `livespec_token_9999=T` alone → 401;
  - `POST /?t=T` without cookie → 401, no `set-cookie`; `HEAD /?t=T` → 303;
  - cookie `T` and `?t=WRONG` → 200, no `set-cookie`;
  - `?t=WRONG`, `?t=` and `?t=T&t=T` without cookie → 401, no `set-cookie`;
  - cookie `livespec_token_4317=WRONG` → 401;
  - `GET /_livespec/health` without token → 200 `ok`; with `host: evil.example:4317` → 403;
  - valid cookie with `origin: https://evil.example` → 403; `origin: null` → 403; `origin: http://127.0.0.1:4317` → 200; no origin → 200;
  - valid cookie with `host: evil.example:4317`, `host: localhost:4317`, `host: 127.0.0.1.:4317`, `host: 127.0.0.1:9999` → 403;
  - 401 body contains `run livespec again`.
- [ ] **Step 4:** `bun test tests/web/daemon/guard.test.ts` → FAIL.
- [ ] **Step 5:** Implement `guard`: exact `host` compare → `origin` compare when present → health path → cookie (parse `cookie` header for `livespec_token_<port()>`) → `url.searchParams.getAll("t")` must have exactly one value matching → for GET/HEAD 303 with relative `Location` built from `url.pathname` and the remaining search params → else 401 `text/plain`. Location is never built from `Host`.
- [ ] **Step 6:** Run both files → PASS. Commit `feat(app-daemon): token and Host/Origin request guard`.

---

## Task 3: Shutdown hook registry — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/server/daemon/shutdown.ts`
- Test: `tests/web/daemon/shutdown.test.ts`

**Interfaces:** Produces `ShutdownRegistry`, `createRegistry`, `onShutdown` (bound to the module's default registry), `createShutdown`.

- [ ] **Step 1: Write failing tests** using `createRegistry()` (not the module singleton) and fakes:
  - hooks `a`, `b`, `c`, each async with a `Bun.sleep(5)`, record `start:x`/`end:x`; after `shutdown("SIGTERM")` the log is `start:a,end:a,start:b,end:b,start:c,end:c`; `server.stop` was called before `start:a`; `cleanup` ran after `end:c`; exit codes `[0]`;
  - same with `SIGINT`;
  - `b` throws → `log` received a message naming `b`, `c` still ran, exit `[0]`;
  - `sveltekit:shutdown` is emitted once with the reason, after the hooks;
  - second call while a hook never resolves → exit codes `[1]` immediately (before the first finishes);
  - `registry.add` after shutdown began throws and the hook never runs;
  - `server.stop()` that does not resolve within `drainMs: 20` → `stop(true)` called, then hooks run.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `createRegistry` (array of `{ name, hook }`, `closed` flag) and `createShutdown` (first call: `registry.close()`, race `server.stop()` against `drainMs` default `10_000`, force-stop on timeout, `await registry.run(log)`, emit `sveltekit:shutdown`, `await cleanup()`, `exit(0)`; re-entry: `exit(1)`). Export `const onShutdown = defaultRegistry.add` bound, with a doc comment stating order, sequential execution and the late-registration error.
- [ ] **Step 4:** Run `bun test tests/web/daemon/shutdown.test.ts` → PASS. The placeholder `lib/server/shutdown.ts` stays until Task 6, because `main.ts` still imports it. Commit `feat(app-daemon): ordered shutdown hook registry`.

---

## Task 4: Listener and browser launch — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/server/daemon/listen.ts`, `apps/web/src/lib/server/daemon/browser.ts`
- Test: `tests/web/daemon/listen.test.ts`, `tests/web/daemon/browser.test.ts`

**Interfaces:** Produces `listen`, `PREFERRED_PORTS`, `openBrowser`, `Spawner`.

- [ ] **Step 1: Write failing tests** in `listen.test.ts` with a fake `serve(port)` that throws `Object.assign(new Error("in use"), { code: "EADDRINUSE" })` for a configured set of busy ports and otherwise returns `{ port }`:
  - nothing busy → tried `[4317]`;
  - 4317 busy → tried `[4317, 4318]`;
  - 4317–4326 busy → last try is `0`;
  - requested `5000` busy → throws an error whose message contains `5000`, tried only `[5000]`;
  - an error with `code: "EACCES"` on 4317 → rethrown, no further tries.
- [ ] **Step 2:** Implement `listen`; run → PASS.
- [ ] **Step 3: Write failing tests** in `browser.test.ts` with a fake spawner recording `(cmd, args)` and exposing `emit("error"|"exit", …)`:
  - darwin → `open [url]`; linux → `xdg-open [url]`; `LIVESPEC_BROWSER=/x/b` → `/x/b [url]`;
  - `unref()` called;
  - `error` event → one `log` call containing `Could not open the browser` and the URL;
  - `exit` with 3 → one log call as above; `exit` with 0 → no log;
  - a spawner that throws synchronously → logged, no throw.
- [ ] **Step 4:** Implement `openBrowser`; the real spawner (used in Task 6) is `spawn(cmd, args, { detached: true, stdio: "ignore" })` from `node:child_process`. Run → PASS.
- [ ] **Step 5:** Commit `feat(app-daemon): loopback listener with port retry and detached browser launch`.

---

## Task 5: Single instance — implements 5

**Covers:** 5.1
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `apps/web/src/lib/server/daemon/instance.ts`
- Test: `tests/web/daemon/instance.test.ts`

**Interfaces:** Produces `acquireInstance` and its result union (see `InstanceLock` in Contracts).

- [ ] **Step 1: Write failing tests** on a fresh `mkdtemp` dir per test, `isAlive`/`probe` fakes, `sleep` fake advancing a counter:
  - empty dir → `acquired`; `instance.json` exists with mode `0o600` and `{ pid, port: null }`; after `record(4317, "T")` the file holds `port: 4317, token: "T"`; `release()` removes it;
  - file `{ pid: 42, port: 4317, token: "T" }`, `isAlive(42)` true, `probe(4317)` true → `{ kind: "running", port: 4317, token: "T" }`, file untouched;
  - same with `isAlive` false → `acquired`, file now has the new pid;
  - `isAlive` true but `probe` false → `acquired` (stale);
  - file is empty or `"{"` → `acquired` (stale);
  - live pid with `port: null`, fake becomes `port: 4317` after two sleeps → `running`; never gets a port within `waitMs: 100` → throws an error mentioning another instance starting;
  - two concurrent `acquireInstance` calls on a stale file → exactly one `acquired`, and the winner's file is never removed by the loser (assert file pid equals the winner's after both settle); the loser is `running` once the winner records;
  - `takeover.lock` older than 5 s (set `mtime` with `utimes`) → removed and takeover proceeds; a fresh one → acquisition waits and restarts.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement: `open(path, "wx", 0o600)` → write `{ pid, port: null, token: "" }`; on `EEXIST` read and parse; decide live/starting/stale; stale → take `takeover.lock` with `wx`, re-read and compare content, `rm` only if unchanged, create with `wx`, remove the lock; lost lock or changed content → restart acquisition. One total budget `waitMs` (default 5000) covers polling and restarts; on exhaustion throw `Another livespec instance is starting or holds the lock in <dir>`; `record` rewrites the file in place (`writeFile` with mode 0o600); `release` removes it only when it still holds our pid.
- [ ] **Step 4:** Run → PASS. Commit `feat(app-daemon): single-instance file with stale takeover`.

---

## Task 6: Daemon composition and entry — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2, Task 3, Task 4, Task 5

**Files:**
- Create: `apps/web/src/lib/server/daemon/daemon.ts`
- Modify: `apps/web/src/main.ts`
- Delete: `apps/web/src/lib/server/port.ts`, `apps/web/src/lib/server/shutdown.ts`, `tests/web/entry-units.test.ts` (it only tests those two)
- Test: `tests/web/daemon/daemon.test.ts`

**Interfaces:** Consumes everything from Tasks 1–5. Produces `runDaemon`, `DaemonDeps`.

- [ ] **Step 1: Write failing tests** with every dependency faked (temp `LIVESPEC_DATA_DIR`, fake `serve` returning `{ port, stop }`, recording `spawn`, `out`, `err`, `exit`, `onSignal` capture):
  - fresh start → `out` first message is `Listening on http://127.0.0.1:4317/`; spawn called once with a URL matching `^http://127\.0\.0\.1:4317/\?t=[A-Za-z0-9_-]{43}$`; `instance.json` records port 4317 and that token; `serve` received the guarded handler (a request without token through it → 401);
  - `--no-open` → no spawn; `out` contains the tokened URL;
  - running instance in the data dir (`isAlive`/`probe` true) → no `serve` call, spawn with that instance's URL, `exit(0)`; with `--no-open --port 9` → URL printed, no spawn, `exit(0)`;
  - `--bogus` → `err` contains `--bogus`, `exit(2)`, no `serve`;
  - `serve` failing for requested port → `err` names the port, `exit(1)`, instance file released;
  - `acquireInstance` throwing (another instance still starting) → `err` carries its message, `exit(1)`;
  - signal handlers are registered before the first `serve` call;
  - fake `serve` returning a server with `port: undefined` → that server's `stop(true)` is called, instance file released, `exit(1)`;
  - the guarded fetch uses the port returned by `serve` (fake returns 5555 for a `0` request after 4317–4326 are busy → a request with `host: 127.0.0.1:5555` and the token passes);
  - captured SIGTERM callback → hooks registered via the registry passed in run, instance file removed, `exit(0)`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `runDaemon` as a short sequence of calls to the units; each step lives in its unit, `runDaemon` only orders them and maps errors to exit codes (`UsageError` → 2, others → 1). Accept an optional `registry` dep defaulting to the module registry so tests stay isolated.
- [ ] **Step 4:** Replace `main.ts` with an `Entry` that ignores `routes` and passes real effects to `runDaemon`; `serve` is `(port, fetch) => Bun.serve({ hostname: "127.0.0.1", port, fetch })`. `runDaemon` builds `guard({ port: () => bound, token, handler })` before `listen` and sets `bound` from the returned server (throw if `server.port` is undefined). Real `isAlive` uses `process.kill(pid, 0)` (catch `ESRCH` → false, `EPERM` → true); real `probe` fetches `http://127.0.0.1:<port>/_livespec/health` with `Host` set and a 1 s `AbortSignal.timeout`, true only for body `ok`.
- [ ] **Step 5:** Delete the placeholder files listed above; run `bun test tests/web/daemon` and `bun run typecheck` → PASS.
- [ ] **Step 6:** Commit `feat(app-daemon): compose the daemon entry`.

---

## Task 7: Executable end-to-end tests — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Hard
**Blocked by:** Task 6

**Files:**
- Modify: `tests/web/executable.test.ts`
- Create: `tests/web/fixtures/record-browser.sh` (appends `$1` to `$LIVESPEC_BROWSER_LOG`, exit 0) and `tests/web/fixtures/fail-browser.sh` (exit 3), both `chmod +x`

**Interfaces:** Consumes the built `apps/web/build/server`.

- [ ] **Step 1:** Change `spawnServer` to take args and set `LIVESPEC_DATA_DIR` to a fresh temp dir per test (unless the test passes one) and `LIVESPEC_BROWSER` to the record script; drop `LIVESPEC_PORT` usage in favour of `--port`; add `authed(url)` that does `GET /?t=` with `redirect: "manual"`, reads the cookie and returns a fetch with it.
- [ ] **Step 2:** Rewrite existing tests: chosen port via `--no-open --port <free>`; default port via `--no-open` (assert `> 0`; 4317 may be busy on CI); health with `Host`; assets and page through `authed`; SIGTERM exits 0 and `instance.json` is gone; keep `LIVESPEC_UNKNOWN_SETTING=1` and the `LIVESPEC_XFF_DEPTH=0` failure test.
- [ ] **Step 3:** Add tests: 401 on `/` without token; 303 + cookie then 200; foreign `Origin` → 403; `Host: evil.example:<port>` → 403 (sent as a raw HTTP/1.1 request over `Bun.connect`, since `fetch` may rewrite `Host`; assert the 403 status line); second launch with the same data dir exits 0 within 5 s, prints the first instance's tokened URL (with `--no-open`) and the first instance's port is the only listener; stale `instance.json` (`pid: 999999`) → server starts and file holds the new pid; `--port` held by `Bun.serve` → non-zero exit naming the port; `LIVESPEC_BROWSER=fail-browser.sh` without `--no-open` → stderr contains `Could not open the browser`, server still answers health; without `--no-open` the record script log contains the tokened URL; busy 4317 skipped (only when 4317 is free to hold at test start, else `test.skipIf`); "listens on loopback only": printed URL host is `127.0.0.1` and a TCP connect (`Bun.connect`) to the first non-loopback IPv4 address from `os.networkInterfaces()` on that port is refused (`test.skipIf` when none).
- [ ] **Step 4:** Run `bun test tests/web/executable.test.ts` → PASS.
- [ ] **Step 5:** Run `bun run check` → all five steps pass; fix any failure in its owning file.
- [ ] **Step 6:** Commit `test(app-daemon): end-to-end tests of the livespec executable`.

---

## Scenario → test

`specs/app-daemon/spec.md`
- Requested port is used → `executable.test.ts` "serves on the requested port"; `args.test.ts` valid args
- Invalid arguments are refused → `args.test.ts` invalid port / unknown flag; `daemon.test.ts` `--bogus` exit 2
- Default directory per OS → `data-dir.test.ts` darwin / linux cases
- Override and creation → `data-dir.test.ts` `ensureDataDir` mode 0700
- Second launch reuses the running instance → `instance.test.ts` running; `daemon.test.ts` running instance; `executable.test.ts` second launch
- Stale instance file is replaced → `instance.test.ts` dead pid / probe false / corrupt file; `executable.test.ts` stale file
- Instance file is private → `instance.test.ts` mode 0600
- Second launch with --no-open or --port → `daemon.test.ts` `--no-open --port 9`
- Launch during another instance's start-up → `instance.test.ts` port null then set / timeout
- Preferred port by default → `listen.test.ts` nothing busy; `daemon.test.ts` fresh start
- Busy port is skipped → `listen.test.ts` 4317 busy; `executable.test.ts` busy 4317
- Requested port in use is fatal → `listen.test.ts` requested busy; `executable.test.ts` `--port` held
- Not reachable on other interfaces → `executable.test.ts` "listens on loopback only": `server.hostname`/printed URL is `127.0.0.1`, and a connection to the machine's first non-loopback IPv4 address (from `os.networkInterfaces()`, skipped when none) is refused
- Request without the token is refused → `guard.test.ts` no cookie; `executable.test.ts` 401
- Token in the URL becomes a cookie → `guard.test.ts` 303 cases; `executable.test.ts` 303 + cookie
- Token in the URL of a non-GET request → `guard.test.ts` `POST /?t=T`
- Wrong token is refused → `guard.test.ts` wrong query / cookie
- Stale link with a valid cookie → `guard.test.ts` cookie + wrong `t`
- Health route is open → `guard.test.ts` health; `executable.test.ts` health
- Foreign Origin is refused → `guard.test.ts`; `executable.test.ts`
- Rebound Host is refused → `guard.test.ts`; `executable.test.ts`
- Opaque Origin is refused → `guard.test.ts` `origin: null`
- Request without Origin passes → `guard.test.ts` no origin
- Same-origin request passes → `guard.test.ts` matching origin
- Browser is opened with the token → `browser.test.ts` command per platform; `daemon.test.ts` spawn URL; `executable.test.ts` record script log
- Failed browser launch is not fatal → `browser.test.ts` error / non-zero exit; `executable.test.ts` fail script
- No browser with --no-open → `daemon.test.ts` `--no-open`
- Hooks run in registration order → `shutdown.test.ts` order (SIGINT and SIGTERM)
- A failing hook does not stop the others → `shutdown.test.ts` `b` throws
- Second signal forces exit → `shutdown.test.ts` second call
- Late registration fails → `shutdown.test.ts` add after close
- Signal stops the executable → `daemon.test.ts` SIGTERM; `executable.test.ts` SIGTERM + instance file gone

`specs/adapter-bun-fork/spec.md`
- App entry chooses the port → `executable.test.ts` "serves on the requested port"
- App entry picks a free port by default → `executable.test.ts` default port
- Health route is served by the entry → `executable.test.ts` health
- Signal stops the server → `executable.test.ts` SIGTERM

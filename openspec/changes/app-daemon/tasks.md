## 1. Arguments and data directory

Blocked by: none

- [x] 1.1 `apps/web/src/lib/server/daemon/args.ts`: parse `--no-open` and `--port` with `parseArgs` (strict); usage errors carry exit code 2; tests in `tests/web/daemon/args.test.ts` (valid, unknown flag, port 0/70000/abc)
- [x] 1.2 `apps/web/src/lib/server/daemon/data-dir.ts`: resolve the dir from env, platform and home (`LIVESPEC_DATA_DIR`, macOS path, `XDG_DATA_HOME`, Linux default) and create it with mode 0700; tests in `tests/web/daemon/data-dir.test.ts`

## 2. Token and request guard

Blocked by: none

- [ ] 2.1 `apps/web/src/lib/server/daemon/token.ts`: 32-byte base64url token, constant-time `matches`; tests in `tests/web/daemon/token.test.ts`
- [ ] 2.2 `apps/web/src/lib/server/daemon/guard.ts`: wrap a fetch handler with Host → Origin → token checks, health route, 303 cookie redirect (GET/HEAD only) with relative `Location` and cookie `livespec_token_<port>`, 401/403 answers; tests in `tests/web/daemon/guard.test.ts` covering every scenario of *Access token* and *Host and Origin checks*

## 3. Shutdown hook registry

Blocked by: none

- [ ] 3.1 `apps/web/src/lib/server/daemon/shutdown.ts`: `onShutdown(name, hook)` registry and `createShutdown` that stops the server (drain, force after 10 s), runs hooks sequentially in order, logs and continues on failure, emits `sveltekit:shutdown`, runs a final cleanup, exits 0; second call exits 1; late registration throws. Tests in `tests/web/daemon/shutdown.test.ts`
- [ ] 3.2 Export `onShutdown` for later modules from `#lib/server/daemon/shutdown.ts` and document the hook contract in its doc comment

## 4. Listener and browser launch

Blocked by: none

- [ ] 4.1 `apps/web/src/lib/server/daemon/listen.ts`: bind `127.0.0.1` with an injected `serve`; without a requested port try 4317..4326 then 0 on `EADDRINUSE`; with a requested port fail with a message naming it; other errors rethrown; tests in `tests/web/daemon/listen.test.ts` with a fake `serve`
- [ ] 4.2 `apps/web/src/lib/server/daemon/browser.ts`: choose `open`/`xdg-open`/`LIVESPEC_BROWSER`, spawn detached with `stdio: "ignore"` and `unref()`, log `Could not open the browser` with the URL on spawn error or non-zero exit; tests in `tests/web/daemon/browser.test.ts` with an injected spawner

## 5. Single instance

Blocked by: none

- [ ] 5.1 `apps/web/src/lib/server/daemon/instance.ts`: `acquire` creates `instance.json` with `wx` and mode 0600 or reports the existing instance; `record(port, token)`; `release`; stale detection via injected `isAlive(pid)` and `probe(port)` (health route `ok`); wait up to 5 s for a starting instance; stale takeover under `takeover.lock` with a content re-check (design decision 5). Tests in `tests/web/daemon/instance.test.ts` on a temp dir with fakes

## 6. Daemon composition and entry

Blocked by: 1, 2, 3, 4, 5

- [ ] 6.1 `apps/web/src/lib/server/daemon/daemon.ts`: `runDaemon` composes args → data dir → instance → listen (guarded `handler`, no `routes`) → record → print `Listening on` → open or print the URL → register signal handlers whose cleanup releases the instance file; second-launch path opens or prints the running URL and exits 0; usage error exits 2. Unit tests in `tests/web/daemon/daemon.test.ts` with fakes for every effect
- [ ] 6.2 Replace `apps/web/src/main.ts` with a thin `Entry` calling `runDaemon` with the real effects (`Bun.serve`, `process.argv`, `process.env`, `process.platform`, `os.homedir()`)
- [ ] 6.3 Delete the placeholder helpers `apps/web/src/lib/server/port.ts`, `apps/web/src/lib/server/shutdown.ts` and `tests/web/entry-units.test.ts`, which only test them

## 7. Executable end-to-end tests

Blocked by: 6

- [ ] 7.1 Update `tests/web/executable.test.ts`: start with `--no-open`, `LIVESPEC_DATA_DIR` in a temp dir and `LIVESPEC_BROWSER` pointing at a recording script; keep the four *Web application served through the fork* scenarios (`--port`, default port, health with `Host`, SIGTERM exit 0) and fetch pages with the token cookie
- [ ] 7.2 Add executable scenarios: 401 without token, `?t=` → 303 + cookie → 200 page and asset, foreign `Origin`/`Host` 403, second launch exits 0 and prints the running URL with no second listener, stale instance file replaced, busy 4317 skipped, `--port` in use fatal, failed browser command logged and server still answers, instance file removed after SIGTERM
- [ ] 7.3 Run `bun run check` and fix every failure

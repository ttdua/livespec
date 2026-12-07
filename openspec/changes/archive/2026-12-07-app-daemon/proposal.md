## Why

`livespec` must start like an app: one command starts the server once, opens the browser on it, and keeps running after tabs close. The placeholder entry from `adapter-bun-fork` only listens on a port: it has no single instance, no browser launch and no protection of the local API, which any web page in the browser can reach on `127.0.0.1` (D11). The UI shell and notifications changes, and every module that must stop cleanly, depend on this entry.

## What Changes

- New `livespec` entry behaviour in `apps/web`: argv (`--no-open`, `--port`), per-OS app data dir, single-instance lock with a second launch opening a tab on the running instance, `127.0.0.1` listener with free-port retry on `EADDRINUSE`.
- Localhost security on every request: `Host` and `Origin` checks and a random token passed once in the opened URL (`?t=`) and kept as an httpOnly cookie.
- Detached browser launch (`open` / `xdg-open`) whose failure is logged, not fatal.
- A shutdown hook registry that runs hooks in registration order on SIGINT and SIGTERM.

**Placeholder entry behaviour**
- From: `adapter-bun-fork` specifies the entry: port from `LIVESPEC_PORT`, `/_livespec/health`, stop on signals.
- To: `adapter-bun-fork` keeps the build and four smoke scenarios of the executable (now started with `--no-open`/`--port`); the detailed entry behaviour is specified by `app-daemon`.
- Reason: the issue states that `app-daemon` replaces the placeholder entry.
- Impact: breaking for anyone starting the executable with `LIVESPEC_PORT` (replaced by `--port`); no other consumer exists yet.

## Capabilities

### New Capabilities
- `app-daemon`: the `livespec` binary entry: argv, app data dir, single instance, listener and port choice, URL token, `Host`/`Origin` checks, browser launch, shutdown hook registry.

### Modified Capabilities
- `adapter-bun-fork`: requirement *Web application served through the fork* drops `LIVESPEC_PORT` for `--port` and defers detailed entry behaviour to `app-daemon`.

## Impact

- Code: `apps/web/src/main.ts` and new modules under `apps/web/src/lib/server/`; the placeholder helpers `port.ts` and `shutdown.ts` are replaced.
- Tests: `tests/web/executable.test.ts` and `tests/web/entry-units.test.ts` move to the new argv and security behaviour.
- Environment: `LIVESPEC_DATA_DIR` (data dir override) and `LIVESPEC_BROWSER` (browser command override), both used by tests and development runs; `LIVESPEC_PORT` is no longer read.
- Files on disk: the app data dir and an instance file inside it, private to the user.
- No new dependencies; Bun and Node built-ins only.

## Why

Playwright (`127.0.0.1:4399`) and e2e Army journeys (`127.0.0.1:4410`) listen on fixed ports, so two worktrees cannot run `bun run test:e2e` or `bun run test:journeys*` at the same time. The second run fails with "port already used" or `APP_UNREACHABLE`, and a journey replay can attach to the other worktree's dev server through `reuseExisting`. Parallel worktrees are the normal way changes are built here, so runs currently wait on each other.

## What Changes

**Journey dev server port**
- From: `e2e.config.ts` declares the fixed `app.url` `http://127.0.0.1:4410` and reuses an already running server (`reuseExisting: true`).
- To: `app.url` asks e2e Army for a free loopback port (`http://127.0.0.1:0`), the dev server command binds `{port}`, `app.identity` stays pinned to `http://127.0.0.1:4410/`, and the run always starts its own server.
- Reason: the cache key uses `app.identity`, so the committed cache keeps replaying while each run gets its own port.
- Impact: non-breaking. CI and the committed `.e2e/cache/` are unchanged. A dev server that is already running is no longer reused.

**Playwright dev server port**
- From: port `4399` is hardcoded in `playwright.config.ts` and in eight `tests/e2e/*.e2e.ts` files.
- To: `LIVESPEC_E2E_PORT` (default `4399`) sets the port in one place. Tests take `baseURL` from the Playwright project.
- Reason: a second worktree can run Playwright on another port.
- Impact: non-breaking. Without the variable, behaviour is the same as today.

**Documentation**: `AGENTS.md` documents `LIVESPEC_E2E_PORT` and states that journeys pick a free port.

## Capabilities

### New Capabilities

### Modified Capabilities
- `user-journeys`: "Journey runner configuration" replaces the fixed loopback `app.url` with a free loopback port, a pinned cache identity, and no reuse of a running server.
- `repo-scaffold`: adds a requirement for the Playwright test server port (env override with a default) and its documentation in `AGENTS.md`.

## Impact

- Files: `e2e.config.ts`, `playwright.config.ts`, `tests/e2e/*.e2e.ts` (`browser.newContext` origins), `AGENTS.md`, plus repository tests in `tests/repo/` (and a small helper for the Playwright port).
- No dependency, schema or public API change. The CI workflow is unchanged.

## Why

The per-run browser token (`?t=` plus the `livespec_token_<port>` cookie) makes every restart (stale cookie → 401), bookmark, private window and non-browser client harder to use, yet livespec is a single-user app on the user's own machine and the `Host`/`Origin` checks already block the threat that matters: foreign web pages (CSRF, DNS rebinding). Dropping the token gives one stable URL that always opens the app.

## What Changes

**Browser access (`app-daemon` › Access token)**
- From: each run makes a token; `?t=` becomes an `HttpOnly` cookie; any other request gets 401, except health and `/mcp`.
- To: no token, no cookie, no 401 from the guard; the requirement is removed. GET requests never have side effects (convention).
- Reason: the token protects nothing that Host/Origin do not, and breaks restarts and bookmarks.
- Impact: non-breaking for users; old `?t=` links still open the app (the parameter is ignored).

**Host and Origin checks**
- From: only `Host: 127.0.0.1:<port>` and `Origin: http://127.0.0.1:<port>`; run before the token check.
- To: also `localhost:<port>` / `http://localhost:<port>`; browser page loads (GET/HEAD) on `localhost` are redirected to the same path on `127.0.0.1`, so the app keeps one origin. `/mcp` and the health route answer on both hosts.
- Impact: non-breaking.

**Port**
- From: without `--port`, try 4317–4326, then an OS-assigned port.
- To: one configured port (default 4317, `--port`/`LIVESPEC_PORT`/`config.toml`); a port in use stops start-up with a message naming it.
- Reason: a bookmark must keep pointing at the app.
- Impact: a user whose 4317 is taken must set a port.

**URLs and instance file**
- From: the browser launch, `--no-open` output and a second launch use `http://127.0.0.1:<port>/?t=<token>`; the instance file holds the token.
- To: the plain `http://127.0.0.1:<port>/`; the instance file holds pid and port only (a `token` field from an older version is ignored).

**Telemetry scrubbing (`observability`)**
- From: both scrubbers filter the URL `t` parameter.
- To: that rule is removed from `scrub.ts`, `pi-acp`'s `scrub.rs` and the shared vectors file; cookies, authorization and query-string removal stay.

**MCP route test (carried over from #38)**
- The `/mcp` route delegate moves into a helper imported by both the route and its test, so changing the delegate fails a test; the guard's `/mcp` cookie bypass goes away.

**Design docs**: D11 in `00-overview.md` becomes "Single user on loopback; `Host`/`Origin` checks only; no browser token"; `10-user-and-web-ui.md` › Opening the app and the `?t=` mentions in `00-overview.md`, `04-change-briefs.md` and `30-platform.md` are updated.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `app-daemon`: removes *Access token*; replaces *Loopback listener with a free port* by *Loopback listener on a fixed port* and *Browser launch* by *Browser launch with the app URL*; modifies *Host and Origin checks* (localhost, redirect), *Single instance* and *Command-line arguments* (plain URL, no token in the instance file). The Purpose line drops the per-run token.
- `observability`: replaces *Scrubbing before send* by *Scrubbing of secrets before send* (no URL token rule); modifies *HTTP request spans* (example query no longer the token). The Purpose line drops "tokens" from the URL sense.

## Impact

- Code: `apps/web/src/lib/server/daemon/{guard,token,daemon,instance,listen}.ts`, `apps/web/src/routes/mcp/+server.ts` (+ new `apps/web/src/lib/server/mcp/serve.ts`), `packages/telemetry/src/scrub.ts`, `packages/telemetry/src/scrub.vectors.json`, `crates/pi-acp/src/scrub.rs`.
- Tests: `tests/web/daemon/{guard,daemon,instance,browser}.test.ts`, `tests/web/executable.test.ts`, `tests/web/mcp-route.test.ts`, telemetry scrub tests (TS and Rust).
- Docs: `docs/design/workbench/{00-overview,04-change-briefs,10-user-and-web-ui,30-platform}.md`, `AGENTS.md`.
- No new dependency, no schema migration; the instance file format shrinks in a backward-compatible way.

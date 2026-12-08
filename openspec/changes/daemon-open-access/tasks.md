## 1. Guard: Host/Origin only, localhost redirect

Blocked by: none

- [x] 1.1 Rewrite `tests/web/daemon/guard.test.ts` for the new rules:
  - no token: no 401 and no cookie
  - both hosts and both origins accepted; `Origin: null`, foreign hosts and origins, and the wrong port refused
  - GET/HEAD on `localhost` redirected with 307 to `127.0.0.1`, including `//evil.com/x`
  - health and `/mcp` served on `localhost` without a redirect
  - POST on `localhost` passes through
  - an old `?t=` link is served
- [x] 1.2 Rewrite `apps/web/src/lib/server/daemon/guard.ts`: drop the `token` option, the cookie and query handling and the `MCP_PATH` bypass; add the `localhost` allowance and the 307 redirect (design › Guard order)
- [ ] 1.3 Delete `apps/web/src/lib/server/daemon/token.ts` and `tests/web/daemon/token.test.ts`

## 2. Fixed port listener

Blocked by: none

- [x] 2.1 Rewrite `tests/web/daemon/listen.test.ts`: without a port, only 4317 is tried; a busy 4317 throws an error naming it; any port in use throws naming that port; a non-`EADDRINUSE` error is rethrown
- [x] 2.2 Replace `PREFERRED_PORTS` and the OS-port fallback in `apps/web/src/lib/server/daemon/listen.ts` with `DEFAULT_PORT = 4317`

## 3. Daemon, instance file and plain URL

Blocked by: 1, 2

- [ ] 3.1 Update `tests/web/daemon/instance.test.ts`:
  - the record is `{ pid, port }`
  - a running result carries no token
  - a file with an extra `token` field is still read as live
- [ ] 3.2 Update `apps/web/src/lib/server/daemon/instance.ts` to match: `record(port)` and `InstanceRecord`/`InstanceResult` without a token, and the parser ignores `token`
- [ ] 3.3 Update `tests/web/daemon/daemon.test.ts`:
  - a fresh start opens or prints `http://127.0.0.1:4317/`, and a guarded `GET /` is served
  - a second launch opens or prints `http://127.0.0.1:<port>/`
  - a busy default port exits 1 naming 4317
  - the guard uses the bound port
- [ ] 3.4 Update `apps/web/src/lib/server/daemon/daemon.ts`: remove `createToken` and `tokenedUrl`, add `appUrl(port)`, `guard({ port, handler })` and `instance.record(bound)`
- [ ] 3.5 Update the URL in `tests/web/daemon/browser.test.ts` to the plain URL

## 4. MCP route delegate helper

Blocked by: none

- [ ] 4.1 Add `apps/web/src/lib/server/mcp/serve.ts` exporting `serveMcp({ locals, request })`, and make `apps/web/src/routes/mcp/+server.ts` export it as `POST`, `GET` and `DELETE`
- [ ] 4.2 Make `tests/web/mcp-route.test.ts` call `serveMcp` in `resolve` instead of its inline copy, and add a case: `GET` through `serveMcp` answers 405 with `Allow: POST`

## 5. Executable end-to-end tests

Blocked by: 3, 4

- [ ] 5.1 In `tests/web/executable.test.ts`:
  - `spawnServer` passes `LIVESPEC_PORT=<freePort()>` unless the launch sets a port, so no test depends on 4317 being free
  - the `tokenUrl`/`authed` helpers are removed, and every test fetches the plain URL
- [ ] 5.2 Replace the token tests with these tests:
  - plain `GET /` is served with no cookie
  - `GET /?t=abc` is served with no cookie set
  - a `localhost` page load gets 307 to `127.0.0.1`
  - `localhost` health is `ok`
- [ ] 5.3 Replace "skips a busy 4317" with "a busy default port is fatal" (skip when 4317 cannot be held), and "listens on some port by default" with "listens on 4317 by default" (same skip)
- [ ] 5.4 Update the second-launch, browser-launch and stale-instance tests to expect the plain URL and an instance file without a token
- [ ] 5.5 Extend the MCP executable test:
  - `POST /mcp` without a bearer token gets 401 with `WWW-Authenticate: Bearer` on both hosts
  - `GET /mcp` on `localhost` is not redirected
  - a foreign Origin gets 403
  - Nothing in the executable issues session tokens yet, so the authenticated path is covered by `serveMcp` in group 4, the first option the issue offers
- [ ] 5.6 Update `tests/web/telemetry/bundle.test.ts` and `tests/web/telemetry/remote-error.test.ts`:
  - pass a free port and fetch the plain URL without a cookie
  - in `remote-error`, drop the "token not in envelopes" assertion

## 6. Telemetry scrubbing without the URL token

Blocked by: none

- [ ] 6.1 Update `packages/telemetry/src/scrub.vectors.json`:
  - replace the `t`-parameter vector with "keeps the t query parameter" (URL unchanged)
  - replace `?t=SECRET` in the other vectors with neutral text
- [ ] 6.2 Remove the `[?&;]t=` pattern from `packages/telemetry/src/scrub.ts`, and adjust `scrub.test.ts` and `web.test.ts` (`/?q=SECRET`)
- [ ] 6.3 Remove the `t=` pattern from `crates/pi-acp/src/scrub.rs`, and adjust the idempotence test and the `crates/pi-acp/src/telemetry.rs` transport test to use a forge-token string

## 7. Docs, convention and main-spec Purpose lines

Blocked by: none

- [ ] 7.1 Update the design docs:
  - D11 and the daemon line in `docs/design/workbench/00-overview.md`
  - Opening the app in `10-user-and-web-ui.md`
  - the port, token and 401 bullets and the scrubbing bullets in `scripts/design/briefs.ts` and the generated `04-change-briefs.md`
  - the scrubbing bullet in `30-platform.md`
  - "URL token" in `03-change-breakdown.md` and `03-change-breakdown.json`
- [ ] 7.2 Add to `AGENTS.md` › Conventions: GET requests never have side effects; mutations go through SvelteKit `command`/`form` (POST)
- [ ] 7.3 Record for sync and archive: update the Purpose lines of `openspec/specs/app-daemon/spec.md` (no per-run token; Host/Origin checks on loopback) and `openspec/specs/observability/spec.md` (no URL token in the scrubbing list). A delta cannot carry Purpose edits, so this is applied when the main specs are synced

## Why

Remote functions and live streams shipped before the rules in `30-platform.md` §1b. The binary's `Bun.serve` has no `idleTimeout`, so a quiet event stream is reset after about 12 s (reproduced with Bun 1.4); only an untested adapter line keeps it open. Every remote call appears as `POST /_app/remote/<hash>` in traces, validation failures vanish without a log, and an unimported `.remote.ts` file fails silently. The `ui-*` live screens need this closed first.

## What Changes

**Live streams**
- From: `Bun.serve` without `idleTimeout`; stream survival rests on one untested line in the adapter handler.
- To: the daemon sets `idleTimeout`, sends a `: heartbeat` comment every 15 s on every event stream, and a test through the compiled binary proves a stream quiet for 20 s stays open and that closing it aborts `request.signal`.
- Impact: non-breaking.

**Tracing**
- From: one `http.server` span per request, named by the opaque `/_app/remote/<hash>` path; a stream's span ends when the response is returned.
- To: each remote call is a span `remote:<file>/<name>`; a live stream has a span that ends when the stream ends; validation failures are logged at `debug` without values.
- Impact: non-breaking; the existing request span stays.

**Guard coverage**
- A remote `POST` and a live `GET` are refused with a foreign `Origin` or `Host` and accepted on `127.0.0.1:<port>`. There is no cookie check: the daemon has no token (D11); the stale "URL token cookie" wording in `30-platform.md` §1b and the change brief is corrected.

**Repository test for remote files**
- A `*.remote.ts` lives under `src/lib/features/<feature>/remote/` (or `src/routes/` for the existing dev files), exports only remote functions, and is reachable from a page, a hook or `hooks.server.ts`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-daemon`: adds requirements for idle-safe event streams (`idleTimeout`, heartbeat, abort on close) and for the Host and Origin checks on remote and live requests; the existing "no token, cookie or 401" requirement is unchanged.
- `observability`: adds requirements for remote-call spans, live-stream spans and debug logging of validation failures; the existing `HTTP request spans` requirement is unchanged.
- `repo-scaffold`: adds a requirement for the remote file conventions checked by a repository test inside `bun run check`.

## Impact

- Code: `apps/web/src/main.ts`, `apps/web/src/lib/server/daemon/` (stream heartbeat wrapper), `apps/web/src/lib/server/composition/request.ts`, `packages/telemetry/src/web.ts`, `apps/web/vite.config.ts` (Kit tracing, if the spike confirms it).
- Tests: `tests/web/` (compiled binary stream and guard tests), `tests/repo/remote-files.test.ts`, package tests for telemetry.
- Docs: `docs/design/workbench/30-platform.md` §1b and `04-change-briefs.md` wording.
- No new dependency, no schema or public API change. Unblocks `ui-shell-dialogs-remote-ready` (#109).

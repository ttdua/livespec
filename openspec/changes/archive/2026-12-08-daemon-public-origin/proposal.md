## Why

In the compiled `livespec` binary every same-origin `POST` (remote `command`, remote `form`, form actions) is refused with 403 by SvelteKit's CSRF check (issue #77). The forked adapter assumes TLS terminates upstream and rewrites requests to `https://127.0.0.1:<port>`, while the daemon guard only admits `Origin: http://127.0.0.1:<port>`, so no request passes both. Every write path of the workbench depends on `POST`, so this blocks all mutating features.

## What Changes

**Public origin of the SvelteKit handler**
- From: derived per request, defaulting to `https://<host>` unless `ORIGIN` or `PROTOCOL_HEADER` is set in the environment.
- To: the entry can set the public origin at run time; the daemon sets `http://127.0.0.1:<bound port>` as soon as the port is bound.
- Reason: only the daemon knows the bound port, and it is known only after the handler module has loaded.
- Impact: non-breaking. Without an entry, or when the entry never sets an origin, the handler behaves as upstream does.

**Adapter entry contract**
- From: the entry receives `handler` and `routes`.
- To: the entry also receives `setOrigin`.
- Reason: lets the application own the public origin as it already owns the listener.
- Impact: `src/handler.js` and `src/entry.js` diverge from upstream; the fork README and upstream hashes change.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `adapter-bun-fork`: "Application-owned entry" adds the run-time public origin passed to the entry.
- `app-daemon`: "Host and Origin checks" requires that a same-origin `POST` is served and that the application sees `http://127.0.0.1:<port>` as its origin.

## Impact

- `packages/adapter-bun`: `src/handler.js`, `src/entry.js`, `index.d.ts`, `README.md`, `test/upstream-data.ts`, new handler tests.
- `apps/web/src/main.ts`, `apps/web/src/lib/server/daemon/daemon.ts`.
- Tests: `tests/web/daemon/daemon.test.ts`, `tests/web/executable.test.ts`.
- No new dependency, no schema change. The `observability` change can drop its `LIVESPEC_ORIGIN` workaround.

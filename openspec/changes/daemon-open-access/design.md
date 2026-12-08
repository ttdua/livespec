## Context

The guard (`apps/web/src/lib/server/daemon/guard.ts`) runs in front of the SvelteKit handler. Today it checks `Host`/`Origin`, answers the health route, bypasses `/mcp`, and enforces the cookie/`?t=` token. The daemon (`daemon.ts`) creates the token, records it in the instance file (`instance.ts`) and builds the tokened URL. `listen.ts` walks `PREFERRED_PORTS` (4317–4326) and then an OS port. The daemon calls `setOrigin("http://127.0.0.1:<port>")` on the vendored adapter, so SvelteKit's CSRF check compares `Origin` against that single origin.

## Goals / Non-Goals

**Goals:**
- A guard that does only Host/Origin checks, the health route, and the `localhost` → `127.0.0.1` page redirect.
- A fixed port with no fallback.
- Plain URLs everywhere, and no token state.
- A real `/mcp` delegate covered by a test.

**Non-Goals:**
- No change to `packages/adapter-bun`, `@livespec/config` or the MCP session tokens.

## Decisions

- **Guard order.** The steps run in this order:
  1. Host check: `Host` must be `127.0.0.1:<port>` or `localhost:<port>`, else 403.
  2. Origin check: a missing `Origin` passes; otherwise it must be `http://127.0.0.1:<port>` or `http://localhost:<port>`, else 403 (`null` is refused).
  3. `GET /_livespec/health` returns `ok`.
  4. Path `/mcp` goes to the handler.
  5. GET/HEAD with `Host: localhost:<port>` gets a 307 with `Location: http://127.0.0.1:<port><path><search>`.
  6. Everything else goes to the handler.

  Health and `/mcp` come before the redirect, so non-browser clients work on either host. The redirect target is absolute with a fixed origin, so a path like `//evil.com/` cannot become an open redirect.
- **307, not 308.** A temporary redirect is not cached forever by browsers, so a later version can change the rule without stale browser state. It keeps the method, and only GET/HEAD reach it anyway.
- **POST on `localhost` is not redirected.** It goes to the handler, where SvelteKit's origin check (public origin `127.0.0.1`) refuses it as cross-site. That is acceptable: a browser only sends it from a `localhost` page, and that page's load was already redirected. Rejected alternative: a guard-level 403, which duplicates the SvelteKit check.
- **Delete `token.ts` and `tests/web/daemon/token.test.ts`.** `tokenMatches` has no other user (checked with grep). `guard()` loses its `token` option.
- **Fixed port in `listen.ts`.** `PREFERRED_PORTS` and the OS-assigned fallback are removed. `DEFAULT_PORT = 4317` is used when `config.server.port` is unset. Every `EADDRINUSE` throws `Port <n> is already in use`. `AppConfig.server.port` stays optional, so the `app-config` spec is unchanged: the default lives with the listener that owns it.
- **Instance file.** It is written as `{ pid, port }`. The parser no longer requires `token` and ignores the field when present, so a file from an older version still counts as a live instance. `InstanceResult.running` and `record(port)` drop the token.
- **URL helper.** `appUrl(port) = http://127.0.0.1:<port>/` replaces `tokenedUrl` in `daemon.ts`. One helper feeds the listening line, the browser launch, the `--no-open` print and the second launch.
- **MCP delegate helper.** Add `apps/web/src/lib/server/mcp/serve.ts` exporting `serveMcp({ locals, request })`, which resolves `McpHandlerToken` from `locals.scope`. The route exports it as `POST`/`GET`/`DELETE`. `tests/web/mcp-route.test.ts` imports `serveMcp` instead of re-implementing it. Its import chain stays free of `./$types`, so the root `tsc` can resolve it.
- **Scrubber.** Remove the `[?&;]t=` string pattern in TS and Rust, plus the vector named "filters the t parameter…". `t=` inside vector strings that test other rules is replaced with neutral text, so the vectors no longer claim a `t` rule. The `query_string` request field removal and the `HTTP request spans` "no query string" rule stay; that scenario's example URL changes from `/?t=SECRET` to `/?q=SECRET`.
- **GET convention.** One line in `AGENTS.md` › Conventions: "GET requests never have side effects; mutations go through SvelteKit `command`/`form` (POST)."

## Risks / Trade-offs

- [Another local process can drive the app] → Accepted by D11 as revised. The user owns software on their machine.
- [Port 4317 taken by an unrelated program] → Start-up fails naming the port. The user sets `--port`, `LIVESPEC_PORT` or `[server] port`.
- [A GET route added later with side effects becomes reachable by top-level navigation from a foreign page] → The `AGENTS.md` convention. SvelteKit `command`/`form` are POST, and POST from a foreign page is refused by the Origin check.
- [Old bookmarks carry `?t=<token>`] → The app serves them. The parameter is ignored and kept in the URL; it is harmless.

## Migration Plan

No data migration. A running old instance's instance file has a `token` field, and a new launcher reads it as a live instance and opens its plain URL. The old guard would answer that URL with 401 until the old instance is restarted. This only matters during the one upgrade, so it is accepted.

## Open Questions

None.

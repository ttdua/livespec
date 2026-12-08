## Design Summary

livespec is a single-user app on the user's own machine. The per-run URL token and its cookie (`app-daemon` › *Access token*) make every restart, bookmark, private window and non-browser client (MCP) harder for the user, and they add no protection against the main local threat: foreign web pages (CSRF, DNS rebinding). The `Host` and `Origin` checks already block that threat. The user is responsible for other software on their machine that sends requests to the daemon. This change drops the browser token and keeps the Host/Origin checks.

**Goals**
- Opening `http://127.0.0.1:<port>/` or `http://localhost:<port>/` serves the app after a daemon restart, a browser restart, from a bookmark or in a private window.
- A foreign `Host` or `Origin`, or `Origin: null`, still gets 403.
- One stable URL per user: a fixed port (default 4317, configurable through `AppConfig`), so bookmarks keep working.
- A second launch opens the plain URL of the running instance.
- `/mcp` keeps its behaviour: `Authorization: Bearer <session token>` plus the Host/Origin checks. It now also accepts `localhost:<port>`.

**Non-goals**
- MCP session tokens (`mcp-server`) stay as they are. They bind a worker session to its project, subject, role and task, and are not a browser lock.
- No protection against other local processes acting as the user.

**Anti-goals**
- A second browser origin with its own storage, telemetry origin or CSRF view. The app has exactly one origin: `http://127.0.0.1:<port>`.
- Silently moving to another port when the configured port is busy, which would break the bookmark.

**Changes to specified requirements** (stated explicitly)
- `app-daemon` › *Access token*: removed (no `?t=`, no `livespec_token_<port>` cookie, no 401 from the guard).
- `app-daemon` › *Host and Origin checks*: `localhost:<port>` and `http://localhost:<port>` become accepted. The "before the token check" wording goes away. `Origin: null` and requests without `Origin` keep their current treatment.
- `app-daemon` › *Loopback listener with a free port*: no fallback to 4318–4326 or to an OS-assigned port. The configured port (default 4317) in use stops start-up with a message naming it.
- `app-daemon` › *Single instance*, *Browser launch*, *Command-line arguments*: the plain URL replaces the tokened URL, and the instance file no longer holds a token.
- `observability` › *Scrubbing before send* and its *URL token is removed* scenario: the `t` query rule is dropped in both scrubbers and the shared vectors file. Cookies and authorization stay filtered.
- Design docs: D11 in `00-overview.md` becomes "Single user on loopback; `Host`/`Origin` checks only; no browser token". `10-user-and-web-ui.md` › Opening the app, and the `?t=` mentions in `00-overview.md`, `04-change-briefs.md` and `30-platform.md` are updated.

**Convention**: GET requests never have side effects. SvelteKit `command`/`form` are POST. This is written in `AGENTS.md`, because with no token a GET is reachable by top-level navigation from anywhere.

**Carried over from mcp-server (#38)**: the `/mcp` route delegate moves into a helper that the route and its test both import, so changing the delegate fails a test. With the cookie gate gone, the guard's `/mcp` bypass is removed.

## Alternatives Considered

### Alternative A: Redirect `localhost` to `127.0.0.1` (chosen)
- **Approach**: the guard accepts both hosts. Browser page loads (GET/HEAD) on `localhost:<port>` get a redirect to the same path and query on `127.0.0.1:<port>`. `/mcp` and the health route answer on either host without redirecting.
- **Pros**: one app origin, so `setOrigin`, SvelteKit's CSRF check, browser storage and the telemetry origin are unchanged. Both URLs work for the user.
- **Cons**: a user who types `localhost` sees `127.0.0.1` in the address bar.

### Alternative B: Per-request public origin
- **Approach**: the app derives its public origin from the accepted `Host` header, so both hosts are real origins.
- **Pros**: the address bar keeps what the user typed.
- **Cons**: needs changes in the vendored `packages/adapter-bun`. Browser data splits across two origins.
- **Why not chosen**: costs more and creates the two-origin state that the anti-goals rule out.

### Alternative C: Accept `localhost` for GET only
- **Approach**: accept the `localhost` Host and Origin, change nothing else.
- **Pros**: the smallest diff.
- **Cons**: form posts and `command` calls from a `localhost` page fail SvelteKit's cross-site check with 403. The app half works.
- **Why not chosen**: it fails the goal that `localhost` serves the app.

## Agreed Approach

Alternative A, approved by the user: drop the token and cookie, accept both loopback hosts in the guard, redirect browser page loads from `localhost` to `127.0.0.1`, use a fixed port, and open and print the plain URL.

## Key Decisions

- The user chose Alternative A (redirect `localhost` → `127.0.0.1`).
- From the issue: the port is fixed, a busy port is fatal and named, and the instance file holds no token.
- My call: an instance file that still carries a `token` field (written by an older version) is read with the field ignored, not treated as corrupt.
- My call: non-GET/HEAD requests on `localhost` pass the guard without a redirect. A browser never sends them from a `localhost` page, because its page loads were redirected first.
- My call: the GET-without-side-effects convention lives in `AGENTS.md` and is not enforced by a test.

## Open Questions

None.

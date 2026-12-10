## Design Summary

Issue ttdua/livespec#103 closes the gaps that shipped before the remote functions rules (`30-platform.md` §1b): the web server must keep live streams open while idle, remote calls must be told apart in traces, and an unimported remote file must fail a repository test instead of silently not being served. The design in the issue is settled; this brainstorm confirms it and resolves one conflict with the living specs.

Observable outcomes:

- A live stream quiet for 20 s through the compiled binary stays open, and closing it stops the server generator (`request.signal` aborts).
- A remote call shows up in traces under `remote:<file>/<name>`; a live stream has a span that ends when the stream ends.
- Validation failures are logged at `debug` without values.
- A `*.remote.ts` that is misplaced, exports anything but remote functions, or is imported by no page or hook fails a repository test.
- A remote `POST` and a live `GET` are refused with a foreign `Origin` or a foreign `Host` and accepted on `127.0.0.1:<port>`.

Existing requirements involved (living specs):

- `app-daemon` › Host and Origin checks: "No other access check SHALL apply to browser requests: no token, cookie or 401." Not altered by this change; the guard tests assert it for remote traffic.
- `app-daemon` › Loopback listener on a fixed port: the server is created here; this change adds an idle behaviour for event streams to the daemon's listener.
- `observability` › HTTP request spans: `http.server` span named `<METHOD> <route id>`. This change **adds** remote-call and live-stream spans; the request span itself stays as specified.
- `repo-scaffold` › Single quality command / Web application configuration: the repository test runs inside `bun run check`.

## Alternatives Considered

### Alternative A: Guard tests as the issue is worded (URL token cookie)
- **Approach**: Assert that a remote `POST` and a live `GET` are refused without a URL token cookie.
- **Pros**: Matches the issue text literally.
- **Cons**: The app has no cookie (D11, `app-daemon` spec); the test could never pass without adding authentication.
- **Why not chosen**: Contradicts a living requirement; the issue and §1b wording predates #110.

### Alternative B: Reintroduce a URL token cookie
- **Approach**: Add a token cookie to the guard so the issue wording holds.
- **Pros**: Defence in depth for remote calls.
- **Cons**: Reverses D11 and the spec, is new product behaviour, and is outside this issue's scope.
- **Why not chosen**: Not what the change is for.

### Alternative C: Guard tests on Host and Origin only (chosen)
- **Approach**: Refuse on foreign `Origin` or `Host`, accept on loopback, no cookie assertion; correct the stale wording in `30-platform.md` §1b and the change brief.
- **Pros**: Consistent with D11 and the specs; tests the real guard.
- **Cons**: Small docs edit outside code.
- **Why not chosen**: n/a, this is the choice.

## Agreed Approach

Alternative C for the guard, and the issue's design for everything else: a server that never times out an event stream, spans named by function, a debug log for validation failures, and a repository test for remote files. Specs touched: `app-daemon`, `observability`, `repo-scaffold` (modified); no new capability. Anything owned by another change uses the ports and in-memory fakes from `domain-contracts`.

## Key Decisions

- The URL token cookie is gone (confirmed by the user): the guard tests cover `Host` and `Origin` only.
- The change corrects the "URL token cookie" wording in `30-platform.md` §1b and the guard-tests bullet of the brief to match D11.
- No change to `ui-shell-dialogs` code; this change builds on it after merge.
- The change unblocks `ui-shell-dialogs-remote-ready` (#109).

## Open Questions

None. The mechanics (where the idle timeout is set, how spans wrap remote calls and streams, how the repository test finds remote files) are decided in `design.md`.

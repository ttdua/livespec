## Design Summary

**Intent.** `livespec` is one Bun binary (D9). Running it must feel like opening an app: it starts the server once, opens the browser on it, and keeps running when tabs close. Running it again opens a new tab on the instance already running. The local API is guarded because any web page in the user's browser can reach `127.0.0.1` (D11). This change replaces the placeholder entry from `adapter-bun-fork` (#15) with that real entry. `ui-shell-dialogs` (#49) and `notifications` (#60) build on it, and later modules (store, session pool) register their shutdown work with it.

**Goals (settled in issue #16).**
- argv: `--no-open` and `--port`.
- App data dir per OS: `~/Library/Application Support/livespec` on macOS, `~/.local/share/livespec` on Linux.
- Single instance: a second launch opens a browser tab on the running instance and exits without starting a server.
- Listen on `127.0.0.1` only, on a free port, retrying on `EADDRINUSE`.
- A random token in the opened URL (`?t=`) becomes an httpOnly cookie. Every request is checked for the token, its `Host` and its `Origin`.
- The browser is launched detached (`open` / `xdg-open`). Closing tabs never stops the app.
- A shutdown hook registry: later modules register hooks that run in order on stop.

**Non-goals.** First-run environment check, Connections, project list and any UI (later changes). Settings storage (`project-settings`). The SQLite store and its migrations (`sqlite-store`). Desktop notifications. Windows. Auto-start at login or a system service.

**Anti-goals.** Any request from another site or a rebound DNS name reaching the app. Two servers for one user. A failed browser launch preventing start-up. Hooks that later modules cannot order or that run twice.

**Acceptance criteria (settled).**
- A request without the token gets 401; a request with a foreign `Origin` is refused.
- A second launch does not start a second server.
- A failed browser launch is logged, not fatal.
- Shutdown hooks run in registration order on SIGINT and SIGTERM.

**Existing requirements involved.**
- `adapter-bun-fork` › *Web application served through the fork*: it specifies the placeholder entry (port from `LIVESPEC_PORT`, `Listening on` line, `/_livespec/health`, stop on signals) and says `app-daemon` replaces it. **This change alters that requirement**: the build part stays, and the entry behaviour moves to the new `app-daemon` capability.
- `adapter-bun-fork` › *Application-owned entry*: used as is; the entry owns `Bun.serve`, signals and `sveltekit:shutdown`.
- `adapter-bun-fork` › *Single executable with embedded assets*: unchanged; embedded assets stay served, now behind the same checks.
- `repo-scaffold` requirements (Bun only, `#lib` imports, single `bun run check` gate): followed, not altered.

**Other changes.** No port from `domain-contracts` is needed: the daemon has no domain logic, and its only consumer contract (the shutdown hook registry) is owned here.

## Alternatives Considered

### Alternative A: Self-daemonizing process
- **Approach**: The first launch re-spawns itself detached from the terminal and returns the shell at once; stop is through a signal or a later `livespec stop` command.
- **Pros**: The terminal is free right away; closer to a "real" background service.
- **Cons**: Needs log files, a stop command and pid handling that the issue does not ask for. Ctrl+C no longer stops the app.
- **Why not chosen**: Outside the settled scope (no stop command, no logging design); the acceptance criteria only need a server independent of browser tabs.

### Alternative B: Single instance through the port alone
- **Approach**: Always use one fixed port; if it is busy, assume livespec runs there and open the browser on it.
- **Pros**: No lock file.
- **Cons**: Any other program on that port is mistaken for livespec; the second launch cannot know the token, so the tab would get 401. Conflicts with "free port with retry".
- **Why not chosen**: Fails the token flow and the free-port goal.

### Alternative C: Foreground app with an instance file in the app data dir (chosen)
- **Approach**: The process started by `livespec` serves until it gets SIGINT or SIGTERM. An exclusive instance file in the app data dir records the running instance, so a second launch can find it, open a tab with its token and exit. Stale files from crashed runs are detected and taken over.
- **Pros**: Meets every acceptance criterion; the second launch opens a working, authenticated tab; no extra commands.
- **Cons**: The terminal that started it stays attached; the instance file holds the token and must be private to the user.

## Agreed Approach

Alternative C. It is the only one that lets a second launch open an authenticated tab on the running instance while keeping the port free to choose, and it needs nothing beyond the settled scope. "Background" means independent of the browser: closing every tab leaves the app and its workers running.

## Key Decisions

- Settled by the issue: everything under Goals above.
- My call: the app runs in the process started by `livespec` and stops on SIGINT or SIGTERM; there is no self-detach and no stop command.
- My call: the instance file, readable only by the user, records the running instance (process, port, token) so a second launch can open an authenticated tab; a file left by a dead process is taken over.
- My call: an environment override of the app data dir exists so tests and development runs stay isolated from the user's real instance.
- My call: with `--no-open`, or when the browser cannot be launched, the URL with its token is printed so the user can open it by hand.
- My call: the token check covers every path, embedded assets included, except a liveness route that reveals nothing; `Host` and `Origin` checks cover every path without exception.
- My call: shutdown hooks run one after another in registration order after the server stops accepting requests; a failing hook is logged and the rest still run.

## Open Questions

None. The issue lists none, and the design is confirmed as settled.

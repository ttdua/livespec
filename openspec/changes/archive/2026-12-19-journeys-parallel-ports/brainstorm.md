## Design Summary

Two worktrees must run `bun run test:e2e` (Playwright) and `bun run test:journeys:replay` (e2e Army) at the same time and both pass. CI keeps its current behaviour and default ports, and the committed journey cache (`.e2e/cache/`, 219 entries) replays without re-recording.

Today both runners use fixed ports: Playwright `127.0.0.1:4399`, journeys `127.0.0.1:4410`. A second worktree's run fails with "port already used" or `APP_UNREACHABLE`. Because journeys set `reuseExisting: true`, a replay can also attach silently to another worktree's dev server.

Findings that shape the design:

- The e2e Army cache key does not depend on the port itself. It uses `app.identity`, which falls back to the `app.url` origin only when unset (`@e2e-dev/core` `resolveTargetApp`). Pinning `identity` to `http://127.0.0.1:4410/` reproduces the digest of every committed entry. The issue's constraint that "the journey port cannot be random" therefore does not hold.
- e2e Army supports `app.url` with port `0`. The run picks a free port and expands `{port}` in the command. This is incompatible with `reuseExisting`.
- Playwright's port is hardcoded in `playwright.config.ts` and in eight `tests/e2e/*.e2e.ts` files that call `browser.newContext({ baseURL: "http://127.0.0.1:4399" })`.

Goals: parallel worktree runs, no cache churn, no change to CI or to the default developer workflow.
Non-goals: parallel journeys inside one run (journeys still share one dev server and fixture state, `workers: 1`), and changing the binary e2e test (it already uses a free port).
Anti-goals: a replay that silently reaches another worktree's server; a setup where each worktree must pick ports by hand for journeys.

This alters the specified requirement `user-journeys` / "Journey runner configuration", which currently demands "a fixed loopback `app.url`".

## Alternatives Considered

### Alternative A: Free port for journeys, env var for Playwright
- **Approach**: journeys declare `app.url` with port `0` and a pinned `app.identity`, and drop `reuseExisting`. Playwright reads a port env var (default 4399) in one place, and its tests take `baseURL` from the project config.
- **Pros**: journeys need no per-worktree setup and can never reach another worktree's server. Cache keys are unchanged. Playwright's change is small.
- **Cons**: a second worktree must still set the Playwright port variable. Journeys can no longer reuse an already running dev server.
- **Why not chosen**: chosen.

### Alternative B: Env vars for both runners
- **Approach**: `LIVESPEC_E2E_PORT` (4399) and a journeys port variable (4410), with `app.identity` pinned and `reuseExisting` kept.
- **Pros**: symmetric, and the dev server can still be reused.
- **Cons**: two variables to set per worktree. Forgetting one brings back the cross-worktree attachment through `reuseExisting`.
- **Why not chosen**: it keeps the main failure mode open and puts manual setup on journeys, which A removes.

### Alternative C: Free ports for both runners
- **Approach**: Playwright picks a free port in its config and shares it with workers through the environment.
- **Pros**: no manual setup anywhere.
- **Cons**: Playwright re-evaluates the config per worker. Picking a port and then binding it later is racy and adds custom code.
- **Why not chosen**: more code and more risk than an env var with a default, for a case that rarely happens with Playwright alone.

## Agreed Approach

Alternative A, approved by the user. It removes manual setup from journeys, the runner that needs it most, and keeps every committed cache entry valid by pinning the identity to the recorded origin. Playwright gets a single env-var override with the current port as the default, so CI and plain local runs are unchanged.

## Key Decisions

- The journeys cache identity stays the recorded origin `http://127.0.0.1:4410/`. A real port change no longer affects cache keys.
- Journeys always start their own dev server on a free port, so `reuseExisting` goes away.
- Playwright's port comes from one environment variable that defaults to 4399. Tests no longer hardcode the origin.
- `AGENTS.md` documents the Playwright variable and states that journeys pick their port automatically.
- The `user-journeys` "Journey runner configuration" requirement changes from "a fixed loopback `app.url`" to a free loopback port with a pinned identity.

## Open Questions

- The exact Playwright env var name is left to design (proposed: `LIVESPEC_E2E_PORT`).

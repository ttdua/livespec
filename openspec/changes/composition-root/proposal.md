## Why

The workbench has a frozen `AppConfig`, a SQLite store and the domain ports, but nothing wires them
together: no module owns the store's lifetime, nothing closes it at exit, and every later change
(project-settings, durable-docs, forge-accounts, observability, …) would otherwise open its own
adapters and read its own settings. One typed DI container and one composition root give those
changes a single place to register into, scopes that match projects, changes and requests, and an
orderly shutdown that closes the store last.

## What Changes

- New package `@livespec/di` (`packages/di`): typed tokens, `singleton` / `scoped` / `transient`
  lifetimes, scopes `app` → `project` → `change` → `request`, missing-binding and cycle errors that
  name the token path, async disposal in reverse creation order. No decorators, no
  `reflect-metadata`, no runtime dependencies.
- New `Logger` and `Tracer` ports in `@livespec/contracts`, with no-op fakes and contract suites.
- New package `@livespec/logging`: the local logger adapter writing JSON lines under
  `<data dir>/logs/`, filtered by `AppConfig.log.level`, rotated by size.
- Composition root in `apps/web/src/lib/server/composition/`: builds the app container from
  `AppConfig` after the instance lock is held, migrates and registers the store, clock, id
  generator, logger and tracer; a request scope per HTTP request in `handle`, exposed through
  `event.locals` so remote functions resolve services by token.
- `@livespec/store`'s `openStore` takes the busy timeout from its caller (the composition root passes
  `AppConfig.storage.busyTimeoutMs`) instead of a hardcoded 5000 ms.
- Repository invariant test: no package other than `@livespec/di` itself imports `@livespec/di`.

**Shutdown order (`app-daemon`)**
- From: drain the server, run the hooks, emit `sveltekit:shutdown`, remove the instance file, exit 0.
- To: drain the server, run the hooks, dispose the app container (store closed last), emit
  `sveltekit:shutdown`, remove the instance file, exit 0. A failing disposal is logged and shutdown
  continues.
- Reason: container disposal registered as an ordinary hook would close the store before hooks that
  later modules register.
- Impact: non-breaking; existing hooks keep their order.

## Capabilities

### New Capabilities
- `composition-root`: the `@livespec/di` container (tokens, lifetimes, scopes, errors, disposal), the
  composition root that wires ports to adapters from `AppConfig`, the per-request scope, the local
  file logger, and the invariant that domain packages never import the container.

### Modified Capabilities
- `app-daemon`: "Shutdown hooks" gains the container disposal step after the hooks; start-up builds
  the app container after acquiring the instance and fails the start when it cannot be built.
- `domain-contracts`: adds the `Logger` and `Tracer` ports with no-op fakes, and their suites join
  "Port contract suites".

## Impact

- New: `packages/di`, `packages/logging`, `apps/web/src/lib/server/composition/`,
  `apps/web/src/hooks.server.ts`, `apps/web/src/app.d.ts`, tests under `packages/*/src` and
  `tests/web/composition/`, a repository test under `tests/repo/`.
- Changed: `packages/contracts` (ports, fakes, testing and entry indexes), `packages/store`
  (`openStore` options), `apps/web/src/lib/server/daemon/{daemon,shutdown}.ts`,
  `apps/web/src/main.ts`, `apps/web/package.json` (workspace dependencies).
- No new third-party dependencies; no database schema change.

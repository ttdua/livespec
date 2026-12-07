## Design Summary

Issue ttdua/livespec#72 settles the scope, out of scope and acceptance criteria; the design follows
[30-platform.md §6](../../../docs/design/workbench/30-platform.md#6-config-composition-and-observability)
and decisions D29–D31. The brainstorm lists no open questions, so this file confirms the design and
records what the existing code adds to it.

**Intent.** Every later change (project-settings, durable-docs, forge-accounts, observability, …)
needs one place where ports meet adapters, built from the frozen `AppConfig`, with a lifetime model
that matches the workbench (app, project, change, request) and an orderly shutdown. Without it each
module would open its own store, read its own settings and leak resources at exit.

**What gets built.**

- `@livespec/di` (`packages/di`): typed tokens; `singleton`, `scoped` and `transient` lifetimes;
  child scopes `app` → `project` → `change` → `request`; errors for an unbound token and for a
  cycle that name the token path; async disposal in reverse creation order. No decorators, no
  `reflect-metadata`; it must work in the `bun build --compile` executable and under svelte-check.
- `Logger` and `Tracer` ports in `@livespec/contracts` with no-op fakes and contract suites, so
  domain code logs and traces without knowing about files or Sentry.
- A local logger adapter: JSON lines under `<data dir>/logs/`, level from `AppConfig.log.level`,
  size-based rotation.
- The composition root in `apps/web/src/lib/server/composition/`: builds the app container from
  `AppConfig`, registers the store, clock, id generator, logger and tracer, opens a request scope
  per HTTP request in `handle` and exposes it on `event.locals`, so remote functions resolve
  services without importing adapters.
- Shutdown disposes the container after every registered shutdown hook, closing the store last.
- A repository invariant test: domain packages never import `@livespec/di`.

**Goals.** One composition root; tests build a container with fakes; domain code never sees the
container. **Non-goals.** Sentry or any remote telemetry (`observability` #73); a DI container in
pi-acp (Rust keeps constructor injection); project and change scopes being opened by real routes
(the container supports them; later changes open them). **Anti-goals.** A service locator imported
by domain code; a second place that reads `AppConfig` or the process environment.

**What the existing code adds (found during recon).**

1. `app-daemon` runs shutdown hooks in registration order. A disposal hook registered by the
   composition root would run before hooks that later modules register, closing the store under
   them. The container must be disposed as its own step after all hooks. **This alters the specified
   requirement `app-daemon` › "Shutdown hooks"**, which today lists the steps: stop accepting
   requests, run hooks, emit `sveltekit:shutdown`, remove the instance file, exit. The new step
   (dispose the app container) goes after the hooks.
2. `sqlite-store` › "Store connection" fixes the busy timeout at "at least 5000 ms", while
   `openStore` hardcodes 5000 and `AppConfig.storage.busyTimeoutMs` (≥ 5000) is not used yet. The
   store will take the configured value; the requirement still holds, so no spec change there.
3. The store must open only after the single-instance lock is held (`app-daemon` › "Single
   instance"), so the app container is built when the daemon starts serving, not at import time. A
   second invocation that finds a running instance never opens the database.
4. `app-config` › "Only the config package reads the process environment" stays intact: the
   composition root receives `AppConfig` and never reads env or argv.
5. `domain-contracts` › "Infrastructure-free contracts" and "No runtime dependency" constrain the
   new ports: `Logger`/`Tracer` ports and fakes are plain TypeScript; the file adapter lives outside
   `@livespec/contracts`.

## Alternatives Considered

### Alternative A: Third-party container (tsyringe, InversifyJS)
- **Approach**: adopt a mature DI library.
- **Pros**: battle-tested features, less code to own.
- **Cons**: both rely on decorators and `reflect-metadata`; neither models the four workbench scopes
  natively; adds runtime dependencies.
- **Why not chosen**: excluded by D30 and the issue (no decorators, no `reflect-metadata`).

### Alternative B: Typed function-only container (awilix-style or hand-written factories)
- **Approach**: no tokens, a typed object of factory functions per scope (`createAppServices(config)`,
  `createRequestServices(app)`), wired by hand.
- **Pros**: zero machinery, full type inference.
- **Cons**: later changes would each edit the same object literals; no uniform cycle or missing
  binding errors; disposal order hand-maintained; lifetimes implicit.
- **Why not chosen**: the issue asks for tokens, lifetimes, scopes and reverse-order disposal as a
  reusable package that thirteen later changes register into.

### Alternative C: Register container disposal as an ordinary shutdown hook
- **Approach**: keep `app-daemon` unchanged; the composition root calls `onShutdown("container", …)`.
- **Pros**: no change to a specified requirement.
- **Cons**: hooks run in registration order, so any hook registered after the composition root runs
  against a closed store, contradicting "disposes the container after the registered hooks".
- **Why not chosen**: violates an acceptance criterion.

## Agreed Approach

A small in-house `@livespec/di` (D30, design §6) plus one composition root in `apps/web`, with the
container disposed by the daemon as a dedicated shutdown step after the hooks (fixing the gap that
Alternative C leaves). It is the only option that meets every acceptance criterion and constraint in
the issue; the technical shape (token API, scope levels, error types, file layout, rotation limits)
is settled in `design.md`.

## Key Decisions

- Scope, out of scope and acceptance criteria come from issue #72 as approved; not reopened.
- The `app-daemon` "Shutdown hooks" requirement is modified to add container disposal after the
  hooks and before `sveltekit:shutdown`/instance-file removal.
- The store is opened with the configured busy timeout; the `sqlite-store` requirement is unchanged.
- Ports owned by other changes are not bound to real adapters here; later changes register them.
- The daemon builds the app container after it holds the instance lock. Under `vite dev`, where the
  daemon entry does not run, `handle` builds it once on the first request from `loadAppConfig`
  (my call: keeps `bun run dev` working without a second wiring path).
- Capability: new spec `composition-root`; deltas to `app-daemon` (shutdown) and `domain-contracts`
  (`Logger`/`Tracer` ports, suites and entry lists).

## Open Questions

None.

## Design Summary

**Intent.** The workbench ships as one Bun binary (D9). Its web layer is SvelteKit served by `@sveltejs/adapter-bun`. Upstream 1.0.3 has two gaps for us (D13). First, its generated entry calls `Bun.serve` itself, so the application cannot choose the port or hostname, add its own routes or own shutdown. The spike worked around this with `instrumentation.server.ts`. Second, with an `envPrefix` set, start-up aborts on any prefixed variable the adapter does not know, and `LIVESPEC_*` is our own namespace. This change vendors a thin fork that closes both gaps. Later changes (first `app-daemon` #16) then build on an entry module the application owns.

**Goals (settled in issue #15).**
- `packages/adapter-bun`: upstream 1.0.3, vendored, with an option naming an application entry module. That module receives the adapter's request `handler` and static `routes` and calls `Bun.serve` itself, so it owns port, hostname, shutdown and extra routes.
- The `envPrefix` rejection of unknown variables is removed.
- `buildOptions.compile` keeps working: one executable with the client assets embedded.
- The diff with upstream stays small. The package README documents it and the rebase steps.
- `apps/web` uses the fork and builds to that executable. A minimal entry starts the server on a port it chooses.

**Non-goals.** Daemon behaviour (argv, single instance, URL token, Host/Origin checks, browser open, data dir): this is `app-daemon` #16. No other upstream adapter behaviour changes. No changes to SvelteKit or `adapter-server`.

**Anti-goals.** A fork that drifts far from upstream and cannot be rebased. Any start-up that needs `node_modules` or files next to the binary.

**Acceptance criteria (settled).**
- The SvelteKit app builds to one executable that runs from an empty directory with no `node_modules`.
- The app entry starts the server on a port it chooses.
- Embedded static assets are served.
- An unknown `LIVESPEC_*` environment variable no longer aborts start-up.

**Existing requirements involved** (`openspec/specs/repo-scaffold/spec.md`); none is altered:
- *Bun workspace layout*: the fork is a new workspace under `packages/`.
- *Pinned core versions*: the fork's dependencies are pinned to exact versions.
- *Web application configuration*: adapter options are set in `apps/web/vite.config.ts`, and no `svelte.config.*` is added.
- *Single quality command*: `bun run check` still builds the web app, now to the executable.
- *Project license*: the fork's `package.json` declares `SEE LICENSE IN LICENSE.md`, and the upstream MIT notice is kept beside the vendored code.

**Other changes.** There are no ports to consume: nothing owned by another change is needed (`domain-contracts` is not involved).

## Alternatives Considered

### Alternative A: Keep upstream and use `instrumentation.server.ts` (spike workaround)
- **Approach**: Install `@sveltejs/adapter-bun` from npm and start the app's own logic from the instrumentation hook.
- **Pros**: No vendored code; plain upgrades.
- **Cons**: The adapter still calls `Bun.serve` with its own port logic, and the app cannot own the listener, extra routes or shutdown. The `envPrefix` guard stays.
- **Why not chosen**: It fails two acceptance criteria and D13.

### Alternative B: Patch the npm package (`bun patch`)
- **Approach**: Install upstream and apply a patch file at install time.
- **Pros**: The diff is explicit; the version bump is visible.
- **Cons**: The patch targets the published files, which are fragile across versions. The code under change is hidden in `node_modules`, so it is harder to test and review in place.
- **Why not chosen**: The design (D13) calls for a vendored fork. Vendoring keeps the code reviewable and testable in the workspace.

### Alternative C: Write our own adapter from scratch
- **Approach**: Write a minimal SvelteKit adapter on `adapter-server` with our own static asset serving.
- **Pros**: Full control, no upstream baggage.
- **Cons**: It reimplements asset tables, ETags, embedding and prerender handling, and loses upstream fixes.
- **Why not chosen**: It is much more code to own, against the "thin fork" decision.

## Agreed Approach

A **vendored thin fork** of upstream 1.0.3 (D13, issue #15). It gets an application-owned entry option and has the `envPrefix` rejection removed. Everything else stays upstream behaviour, and the README records the diff and how to rebase onto a new upstream release. It is the only approach that meets all four acceptance criteria while keeping the owned code small.

## Key Decisions

- Settled by the issue: vendored fork of upstream 1.0.3. The app entry receives `handler` and static routes and owns `Bun.serve`. Remove the `envPrefix` rejection. Keep `buildOptions.compile`. Keep and document a small diff with rebase steps.
- Without an entry option, the fork keeps upstream's own server start, so the diff stays additive.
- `apps/web` gets a minimal placeholder entry. It listens on `127.0.0.1` on a port it chooses and stops on SIGINT/SIGTERM. `app-daemon` replaces it.
- The web build runs under Bun and produces the single executable in `bun run check` and CI.

## Open Questions

None. The issue lists none, and the design is confirmed as settled.

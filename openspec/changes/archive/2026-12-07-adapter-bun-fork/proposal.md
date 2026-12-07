## Why

The workbench ships as one Bun binary (D9). Upstream `@sveltejs/adapter-bun` 1.0.3 calls `Bun.serve` itself, so the application cannot own the port, hostname, extra routes or shutdown. With an `envPrefix` set, upstream also aborts start-up on any unknown prefixed variable, which breaks the `LIVESPEC_*` namespace. `app-daemon` (#16) needs an application-owned entry, so the fork (D13) lands first.

## What Changes

- New workspace package `packages/adapter-bun` (`@livespec/adapter-bun`): upstream `@sveltejs/adapter-bun` 1.0.3 vendored with its MIT notice, plus two changes:
  - **Application entry**: a new `entry` option names a module whose default export receives the adapter's request `handler` and static `routes` and calls `Bun.serve` itself. Without the option, the adapter starts the server as upstream does.
  - **Unknown prefixed variables**
    - From: with `envPrefix` set, an unknown prefixed environment variable aborts start-up.
    - To: unknown prefixed variables are ignored; known ones keep their upstream meaning.
    - Reason: `LIVESPEC_*` is the application's own namespace.
    - Impact: non-breaking for the app; deliberate divergence from upstream.
- `buildOptions.compile` keeps producing one executable with embedded client assets.
- The package README documents every difference from upstream and the rebase steps.
- `apps/web` builds through the fork to a single executable, with a minimal placeholder entry that listens on `127.0.0.1` on a port it chooses. `app-daemon` replaces the placeholder.

## Capabilities

### New Capabilities
- `adapter-bun-fork`: the vendored Bun adapter fork. It covers the application-owned entry, tolerance of unknown prefixed variables, the single executable with embedded assets, upstream parity and its documentation, and the web app served through it.

### Modified Capabilities
None. `repo-scaffold` requirements still hold: the web build stays part of `bun run check` and versions stay exact.

## Impact

- New: `packages/adapter-bun/**`, `apps/web/src/main.ts`, an end-to-end test of the built executable.
- Modified: `apps/web/vite.config.ts` (adapter options), `apps/web/package.json` (Bun-run build, workspace dependency), root `tsconfig.json` (package tests), `AGENTS.md` (drops the `adapter_missing` note), `bun.lock`.
- New dependencies, pinned exact: `@sveltejs/adapter-server` 0.2.0 and `bun-types` 1.4.5, both inherited from upstream.
- `bun run check` now builds the executable, which makes it slower.

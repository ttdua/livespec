---
title: livespec workbench — change briefs
summary: The brief of every change, as published on its GitHub issue, ready for /opsx-ff.
---

Generated from `03-change-breakdown.json` and the briefs; the GitHub issue of each change carries the same text.

## `repo-scaffold` (#2)

**Change name:** `repo-scaffold` · **Module:** `foundation` · **Wave:** 0

### Start

Open a worktree for the change (`wt switch -c change/repo-scaffold --no-cd`), start pi in it, then send:

```text
/opsx-ff repo-scaffold

Context: change `repo-scaffold` of the livespec workbench, GitHub issue ttdua/livespec#2.
Goal: Set up the Bun monorepo that every other change builds on.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
No dependencies.
Capability (new spec): repo-scaffold.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Set up the Bun monorepo that every other change builds on.

### In scope (approved)

- Bun workspace: `apps/web` (SvelteKit 3, Svelte 5 runes, `experimental.remoteFunctions` and async enabled, config in `vite.config.ts`) and `packages/*`.
- TypeScript strict; `#lib` import alias (SvelteKit 3 removed `$lib`).
- `bun test` for packages; oxlint and oxfmt; one `bun run check` script running typecheck, lint, format check and tests.
- GitHub Actions CI running `bun run check` on pull requests and `main`.
- Root `AGENTS.md` with the commands and conventions; `.gitignore`.

### Out of scope

- The adapter fork (`adapter-bun-fork`).
- Database and any domain code.

### Acceptance criteria

- `bun install && bun run check` passes on a clean clone.
- CI runs and passes on a pull request.
- One sample package test and one sample web route build.
- Bun ≥ 1.4, SvelteKit 3 and Svelte 5 are pinned in the lockfile.

### Provides to later changes

Workspace layout, scripts and CI every later change uses.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- None: can start now.

Unblocks: `adapter-bun-fork` #15, `sqlite-store` #17, `domain-contracts` #18.

### Design references

- [30-platform.md › 1. Tech stack](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1-tech-stack)
- [00-overview.md › Constraints](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md#constraints)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `adapter-bun-fork` (#15)

**Change name:** `adapter-bun-fork` · **Module:** `app-shell` · **Wave:** 1

### Start

Open a worktree for the change (`wt switch -c change/adapter-bun-fork --no-cd`), start pi in it, then send:

```text
/opsx-ff adapter-bun-fork

Context: change `adapter-bun-fork` of the livespec workbench, GitHub issue ttdua/livespec#15.
Goal: Vendor a thin fork of `@sveltejs/adapter-bun` 1.0.3 with an application-owned entry.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: repo-scaffold (#2).
Capability (new spec): adapter-bun-fork.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Vendor a thin fork of `@sveltejs/adapter-bun` 1.0.3 with an application-owned entry.

### In scope (approved)

- `packages/adapter-bun`: the upstream adapter with an option to supply an entry module that receives the adapter's `handler` and static routes and owns `Bun.serve` (port, hostname, shutdown, extra routes).
- Drop the `envPrefix` rejection of unknown variables.
- Keep `buildOptions.compile` (single binary with embedded client assets).
- Keep the diff with upstream small; document it and the rebase steps in the package README.

### Out of scope

- Daemon behaviour (`app-daemon`).

### Acceptance criteria

- The SvelteKit app builds to one executable that runs from an empty directory with no `node_modules`.
- The app entry starts the server on a port it chooses.
- Embedded static assets are served.
- An unknown `LIVESPEC_*` environment variable no longer aborts start-up.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `repo-scaffold` #2 (must be merged first)

Unblocks: `app-daemon` #16.

### Design references

- [00-overview.md › Decisions](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md#decisions)
- [00-overview.md › Architecture](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md#architecture)

Other references:

- Spike findings: build with `bun run --bun build`; `$lib` → `#lib`; `Migrator` from `kysely/migration`; the spike used `instrumentation.server.ts` as the entry workaround that this fork replaces.

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `app-daemon` (#16)

**Change name:** `app-daemon` · **Module:** `app-shell` · **Wave:** 2

### Start

Open a worktree for the change (`wt switch -c change/app-daemon --no-cd`), start pi in it, then send:

```text
/opsx-ff app-daemon

Context: change `app-daemon` of the livespec workbench, GitHub issue ttdua/livespec#16.
Goal: The `livespec` binary's entry: background app, browser launch, single instance, localhost security.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: adapter-bun-fork (#15).
Capability (new spec): app-daemon.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The `livespec` binary's entry: background app, browser launch, single instance, localhost security.

### In scope (approved)

- argv: `--no-open`, `--port`; app data dir per OS (`~/Library/Application Support/livespec`, `~/.local/share/livespec`).
- Single-instance lock; a second launch opens a browser tab on the running instance and exits.
- Fixed port (default 4317, configurable); a port in use is fatal; bind `127.0.0.1` only.
- `Host` and `Origin` checks on every request (loopback only); no browser token (D11).
- Detached browser launch (`open` / `xdg-open`); closing tabs never stops the app.
- Shutdown hook registry so later modules stop sessions and close the store in order.

### Acceptance criteria

- A request with a foreign `Host` or `Origin` (or `Origin: null`) is refused with 403.
- A second launch does not start a second server.
- A failed browser launch is logged, not fatal.
- Shutdown hooks run in registration order on SIGINT and SIGTERM.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `adapter-bun-fork` #15 (must be merged first)

Unblocks: `app-config` #71, `ui-shell-dialogs` #49, `notifications` #60.

### Design references

- [10-user-and-web-ui.md › Opening the app](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#opening-the-app)
- [00-overview.md › Decisions](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md#decisions)
- [01-workflow.md › 13. Settings](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#13-settings)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `sqlite-store` (#17)

**Change name:** `sqlite-store` · **Module:** `app-shell` · **Wave:** 1

### Start

Open a worktree for the change (`wt switch -c change/sqlite-store --no-cd`), start pi in it, then send:

```text
/opsx-ff sqlite-store

Context: change `sqlite-store` of the livespec workbench, GitHub issue ttdua/livespec#17.
Goal: The persistence foundation: Kysely on `bun:sqlite`, migrations, transactions and the effects outbox.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: repo-scaffold (#2).
Capability (new spec): sqlite-store.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The persistence foundation: Kysely on `bun:sqlite`, migrations, transactions and the effects outbox.

### In scope (approved)

- Kysely over `bun:sqlite` (WAL, foreign keys, busy timeout) with `kysely-bun-sqlite-dialect`.
- Migration runner (`kysely/migration`); each module owns its migrations folder; a typed `Database` interface composed per module.
- Transaction helper; domain events collected inside the transaction.
- Effects outbox: work decided in a transaction is stored in it and performed after commit, with idempotency keys, retries with backoff, and a failure surfaced after three failures in a row (store first, act after).
- pi-durable opens the same file through `node:sqlite` with table prefix `pi_` (proof test).
- Test helpers: temporary database per test.

### Acceptance criteria

- Migrations apply on a fresh and on an existing database.
- An effect stored in a rolled-back transaction never runs.
- A failing effect is retried with backoff and reported after three failures.
- pi-durable tables and application tables coexist in one file.

### Provides to later changes

`Database`, migrations API, transaction helper, outbox API.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `repo-scaffold` #2 (must be merged first)

Unblocks: `composition-root` #72, `project-settings` #19, `durable-docs` #20, `inputs` #26, `references-search` #27, `model-pools` #34, `usage-metrics` #45, `workflow-packs` #61, `skill-library` #62, `app-events` #105.

### Design references

- [01-workflow.md › 3. Principles](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#3-principles)
- [00-overview.md › Decisions](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md#decisions)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `app-config` (#71)

**Change name:** `app-config` · **Module:** `app-shell` · **Wave:** 3

### Start

Open a worktree for the change (`wt switch -c change/app-config --no-cd`), start pi in it, then send:

```text
/opsx-ff app-config

Context: change `app-config` of the livespec workbench, GitHub issue ttdua/livespec#71.
Goal: One typed bootstrap config, read once at start from argv, env, `config.toml` and defaults.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there.
Merged dependencies to build on: app-daemon (#16).
Capability (new spec): app-config.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

One typed bootstrap config, read once at start from argv, env, `config.toml` and defaults.

### In scope (approved)

- `AppConfig` value with sections `server` (port, open), `storage` (database path, busy timeout), `telemetry` (dsn, environment, release, traces sample rate, logs on/off) and `log` (level); frozen after parse.
- Precedence: argv > env (`LIVESPEC_*`) > `<data dir>/config.toml` > defaults; the data dir itself comes from `LIVESPEC_DATA_DIR` or the OS default, before the file is read.
- Validation with Valibot; an invalid value fails the start naming its source and field path.
- A config file store for the settings page: read, validated write that is atomic (temp file + rename), mode `0600`, unknown keys and comments preserved where the TOML library allows.
- `app-daemon` reads ports, data dir and flags from `AppConfig` instead of `argv`/`env` directly.

### Out of scope

- The settings page UI (`ui-settings-library`).
- Domain settings stored in SQLite (`project-settings`).
- Hot reload: a saved file applies after a restart.

### Acceptance criteria

- The same key set in argv, env and file resolves to the argv value; missing everywhere gives the default.
- `telemetry.traces_sample_rate = 2` fails the start with `config.toml: telemetry.traces_sample_rate`.
- A write leaves the file at mode `0600`, and a crash mid-write never leaves a truncated file.
- No module outside the config package reads `process.env` or `Bun.env` (repo invariant test, adapter-bun's `envPrefix` guard excepted).

### Provides to later changes

`AppConfig`, its loader and the config file store used by the settings page.

### Open questions for the brainstorm

- TOML library: `Bun.TOML.parse` for reading plus a small writer, or a dependency that round-trips comments.

### Dependencies

- `app-daemon` #16 (must be merged first)

Unblocks: `composition-root` #72, `ui-settings-library` #64, `app-config-settings-view` #104.

### Design references

- [30-platform.md › 6. Config, composition and observability](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)
- [01-workflow.md › 13. Settings](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#13-settings)
- [00-overview.md › Decisions](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md#decisions)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `composition-root` (#72)

**Change name:** `composition-root` · **Module:** `app-shell` · **Wave:** 4

### Start

Open a worktree for the change (`wt switch -c change/composition-root --no-cd`), start pi in it, then send:

```text
/opsx-ff composition-root

Context: change `composition-root` of the livespec workbench, GitHub issue ttdua/livespec#72.
Goal: A typed DI container and one composition root that wires every port to its adapter from `AppConfig`.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: app-config (#71), sqlite-store (#17), domain-contracts (#18).
Capability (new spec): composition-root.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

A typed DI container and one composition root that wires every port to its adapter from `AppConfig`.

### In scope (approved)

- `packages/di` (`@livespec/di`): typed tokens, `singleton` / `scoped` / `transient` lifetimes, child scopes `app` → `project` → `change` → `request`, cycle and missing-binding errors naming the token path, async disposal in reverse creation order.
- No decorators and no `reflect-metadata`; works in `bun build --compile` and under svelte-check.
- Composition root in `apps/web/src/lib/server/composition/`: builds the app container from `AppConfig`, registers the store, clock, id generator and logger, and hooks disposal into the shutdown registry.
- `Logger` and `Tracer` ports added to `domain-contracts` with no-op fakes and contract tests.
- Local logger adapter: JSON lines under `<data dir>/logs/`, level from `AppConfig`, size-based rotation.
- Request scope per HTTP request via `handle`/`event.locals`, so remote functions resolve services without importing adapters.

### Out of scope

- Sentry and any remote telemetry (`observability`).
- A DI container in pi-acp (Rust uses constructor injection).

### Acceptance criteria

- A scoped service resolves to one instance per scope and is disposed when the scope ends.
- Resolving an unbound token or a cycle fails with the token path.
- Shutdown disposes the container after the registered hooks, closing the store last.
- Domain packages do not import `@livespec/di` (repo invariant test).

### Provides to later changes

The container, the composition root and the `Logger`/`Tracer` ports every later change registers into.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `app-config` #71 (must be merged first)
- `sqlite-store` #17 (must be merged first)
- `domain-contracts` #18 (must be merged first)

Unblocks: `observability` #73, `project-settings` #19, `durable-docs` #20, `inputs` #26, `references-search` #27, `repo-workspace` #28, `forge-accounts` #31, `model-pools` #34, `mcp-server` #38, `usage-metrics` #45, `ui-shell-dialogs` #49, `workflow-packs` #61, `skill-library` #62.

### Design references

- [30-platform.md › 6. Config, composition and observability](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)
- [00-overview.md › Architecture](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md#architecture)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `observability` (#73)

**Change name:** `observability` · **Module:** `app-shell` · **Wave:** 5

### Start

Open a worktree for the change (`wt switch -c change/observability --no-cd`), start pi in it, then send:

```text
/opsx-ff observability

Context: change `observability` of the livespec workbench, GitHub issue ttdua/livespec#73.
Goal: Errors, traces, performance and logs sent to a Sentry-protocol server such as Rustrak, on only when a DSN is configured.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: composition-root (#72), pi-acp (#37).
Capability (new spec): observability.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Errors, traces, performance and logs sent to a Sentry-protocol server such as Rustrak, on only when a DSN is configured.

### In scope (approved)

- Daemon: `@sentry/bun` initialised by the composition root when `telemetry.dsn` is set; `Logger` and `Tracer` adapters forwarding to Sentry alongside the local file sink.
- Browser: `@sentry/sveltekit` client init, DSN passed from the server at page load, never bundled.
- pi-acp: the `sentry` crate with `sentry-tracing`, DSN and sample rate passed by the daemon at spawn; trace context through ACP `_meta` (`sentry-trace`, `baggage`).
- Spans for HTTP requests, outbox effects and (later) session turns and tool calls; release and environment tags.
- Scrubbing in `beforeSend` / `before_send`: cookies, forge tokens, env values, prompt and file contents; `sendDefaultPii` off.
- Smoke check against a local Rustrak server (`docker compose`) documented in `AGENTS.md`.

### Out of scope

- The settings form for the DSN (`ui-settings-library`).
- Hosting a Rustrak server.

### Acceptance criteria

- Without a DSN no Sentry client is created and no network call is made.
- With a DSN, an error thrown in a remote function appears in Rustrak with a trace linking the browser and the daemon.
- A pi-acp panic during a turn appears under the same trace as the daemon span that started the turn.
- A captured event never contains a forge token, cookie or authorization value (test on the scrubber).
- The compiled binary stays within 10% of its previous size and start time.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `composition-root` #72 (must be merged first)
- `pi-acp` #37 (must be merged first)

Unblocks: `web-remote-platform` #103.

### Design references

- [30-platform.md › 6. Config, composition and observability](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)
- [00-overview.md › Decisions](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md#decisions)

Other references:

- Rustrak: https://rustrak.dev (Sentry protocol, self-hosted).

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `domain-contracts` (#18)

**Change name:** `domain-contracts` · **Module:** `foundation` · **Wave:** 1

### Start

Open a worktree for the change (`wt switch -c change/domain-contracts --no-cd`), start pi in it, then send:

```text
/opsx-ff domain-contracts

Context: change `domain-contracts` of the livespec workbench, GitHub issue ttdua/livespec#18.
Goal: Shared types, ports and in-memory fakes, so every module can build and test without waiting for real adapters.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: repo-scaffold (#2).
Capability (new spec): domain-contracts.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Shared types, ports and in-memory fakes, so every module can build and test without waiting for real adapters.

### In scope (approved)

- `packages/contracts`: branded ids, `Result` and domain errors, shared value types (phase kinds, statuses, priority, tier `basic|broad|deep|frontier`, effort `low…max`, the 14 capability tags and 4 operating traits).
- Ports: `ForgePort`, `GitPort`, `VerifyPort`, `DeciderPort`, `AgentSessionPort`, `UsagePort`, `Clock`, `IdGenerator`, `EventBus` with the domain event catalog.
- An in-memory fake per port, plus a contract test suite per port that real adapters must also pass.
- Domain stays free of infrastructure (ddd-standards).

### Acceptance criteria

- Every port has a fake that passes its exported contract test suite.
- No runtime dependency beyond the standard library.
- The capability tags match the approved list exactly.

### Provides to later changes

The port interfaces and fakes that most later changes depend on: get the shapes right, they are hard to change later.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `repo-scaffold` #2 (must be merged first)

Unblocks: `composition-root` #72, `project-settings` #19, `durable-docs` #20, `inputs` #26, `references-search` #27, `repo-workspace` #28, `forge-accounts` #31, `model-pools` #34, `mcp-server` #38, `role-prompts` #41, `usage-metrics` #45, `workflow-packs` #61, `skill-library` #62, `app-events` #105.

### Design references

- [01-workflow.md › 3. Principles](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#3-principles)
- [20-agents.md › Capability tags, revised for per-session choice (proposal; supersedes the 17-tag list)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#capability-tags-revised-for-per-session-choice-proposal-supersedes-the-17-tag-list)
- [01-workflow.md › 10. Sessions and models](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#10-sessions-and-models)
- [01-workflow.md › 12. Forge (v1)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#12-forge-v1)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `project-settings` (#19)

**Change name:** `project-settings` · **Module:** `workflow-core` · **Wave:** 5

### Start

Open a worktree for the change (`wt switch -c change/project-settings --no-cd`), start pi in it, then send:

```text
/opsx-ff project-settings

Context: change `project-settings` of the livespec workbench, GitHub issue ttdua/livespec#19.
Goal: The Project aggregate and the app and project settings.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: sqlite-store (#17), domain-contracts (#18), composition-root (#72).
Capability (new spec): project-settings.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The Project aggregate and the app and project settings.

### In scope (approved)

- Project: repository (owner, name, forge), connection reference, orchestrator model reference, integration branch, clone path.
- Project settings with defaults: mode `standard`, frontier switch off, `planGate` `always`, `dependencyBlock` `start`, `specConcurrency` `lock`, workflow pack reference.
- App settings: projects root `$HOME/ls_projects`, session limits.
- Settings history; a change of mode applies to sessions created afterwards (event).

### Acceptance criteria

- Defaults match the settings table of the workflow.
- Invalid values are refused with field paths.
- Changing the mode emits an event and does not touch running sessions.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `sqlite-store` #17 (must be merged first)
- `domain-contracts` #18 (must be merged first)
- `composition-root` #72 (must be merged first)

Unblocks: `change-lifecycle` #21, `ui-connections-projects` #50, `workflow-packs` #61, `mcp-library` #63, `project-settings-remote-ready` #106.

### Design references

- [01-workflow.md › 13. Settings](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#13-settings)
- [10-user-and-web-ui.md › Projects](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#projects)
- [10-user-and-web-ui.md › Project settings (so far)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#project-settings-so-far)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `durable-docs` (#20)

**Change name:** `durable-docs` · **Module:** `workflow-core` · **Wave:** 5

### Start

Open a worktree for the change (`wt switch -c change/durable-docs --no-cd`), start pi in it, then send:

```text
/opsx-ff durable-docs

Context: change `durable-docs` of the livespec workbench, GitHub issue ttdua/livespec#20.
Goal: Durable docs as versioned records in SQLite, with draft deltas, validation, deterministic rendering and spec locks.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: sqlite-store (#17), domain-contracts (#18), composition-root (#72).
Capability (new spec): durable-docs.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Durable docs as versioned records in SQLite, with draft deltas, validation, deterministic rendering and spec locks.

### In scope (approved)

- Records: capability (purpose, requirements, scenarios WHEN/THEN, owned paths), product, constraints, glossary term, decision (with status); each versioned.
- Draft delta per change: add, change or remove an item, with the base version it was written against.
- Validator: a requirement has SHALL or MUST and at least one scenario; names unique per capability; glossary terms defined.
- Deterministic renderer to `specs/` markdown: the same records always give the same bytes.
- Spec locks: `lock` (one started change per item; granularity: requirement with scenarios, whole capability for rename or removal, glossary term, decision, whole product, whole constraints) and `detect` (conflict when the base version moved).
- Applying a delta on merge produces new versions.

### Acceptance criteria

- Rendering twice gives identical bytes.
- In `lock` mode a second change writing the same item is refused with the holder named.
- In `detect` mode a moved base version is reported as a conflict.
- A requirement without a scenario fails validation.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `sqlite-store` #17 (must be merged first)
- `domain-contracts` #18 (must be merged first)
- `composition-root` #72 (must be merged first)

Unblocks: `specs-export` #30, `mcp-tools-change` #40, `spec-init` #48, `ui-review-shaping-define` #53, `ui-specs-view` #57, `durable-docs-remote-ready` #98.

### Design references

- [01-workflow.md › 11. Durable docs](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#11-durable-docs)
- [10-user-and-web-ui.md › Durable docs (project knowledge)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#durable-docs-project-knowledge)

Other references:

- Format reference: pi-livespec `openspec/specs/spec-formats`, `spec-validation`.

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `change-lifecycle` (#21)

**Change name:** `change-lifecycle` · **Module:** `workflow-core` · **Wave:** 7

### Start

Open a worktree for the change (`wt switch -c change/change-lifecycle --no-cd`), start pi in it, then send:

```text
/opsx-ff change-lifecycle

Context: change `change-lifecycle` of the livespec workbench, GitHub issue ttdua/livespec#21.
Goal: The Change aggregate: lifecycle, status, priority, dependencies and the scope rule.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: project-settings (#19), workflow-packs (#61).
Capability (new spec): change-lifecycle.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The Change aggregate: lifecycle, status, priority, dependencies and the scope rule.

### In scope (approved)

- No change kinds: the flow follows the pinned pack and recorded facts; `nextPhase` validates and moves one phase, `returnToPhase` returns to any earlier phase.
- Names unique in the project forever (closed and abandoned included), kebab-case, ≤ 41 characters; the application assigns `-2`, `-3` suffixes.
- Not started → Start (pins the pack version resolved by `workflow-packs` in `change.workflow_pack_version_id`) → phases of the pack; Pause, Resume, Interrupt, Abandon; new main session with handoff.
- Pack holder source for started, not closed changes (blocks a project pack switch).
- Derived status with precedence `waiting-for-you` > `blocked` > `paused` > `running` > `waiting-external` > `queued` > `ready`, every reason listed.
- Priority; `dependsOn` with cycle refusal and the `dependencyBlock` setting.
- Scope rule table (class + state → amend, new change or ask); change-iterations cap.
- Context package; timeline step records (repeated phases as new rows).
- List reads for the UI (`30-platform.md` §1b): `listChanges(projectId)` returns every change with its derived status and reasons in one call (no per-change status read), and a project board version that every change event bumps.

### Acceptance criteria

- A taken name gets the next suffix.
- A dependency cycle is refused.
- Start pins the pack version on the change, and a later project pack switch does not change it.
- Status precedence and reasons match the table.
- The scope table gives the approved outcome for every cell.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `project-settings` #19 (must be merged first)
- `workflow-packs` #61 (must be merged first)

Unblocks: `shaping` #22, `requests` #23, `units-and-evidence` #24, `orchestrator` #44, `spec-init` #48, `ui-board` #51, `ui-timelines` #56.

### Design references

- [01-workflow.md › 5. The change lifecycle](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#5-the-change-lifecycle)
- [01-workflow.md › Start, pause, interrupt, sessions](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#start-pause-interrupt-sessions)
- [01-workflow.md › Phases](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#phases)
- [01-workflow.md › Derived status, priority, dependencies](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#derived-status-priority-dependencies)
- [01-workflow.md › Change names (all changes)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#change-names-all-changes)
- [01-workflow.md › Scope rule: amend the change or open a new one](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#scope-rule-amend-the-change-or-open-a-new-one)
- [10-user-and-web-ui.md › Change page: the timeline](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#change-page-the-timeline)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `shaping` (#22)

**Change name:** `shaping` · **Module:** `workflow-core` · **Wave:** 8

### Start

Open a worktree for the change (`wt switch -c change/shaping --no-cd`), start pi in it, then send:

```text
/opsx-ff shaping

Context: change `shaping` of the livespec workbench, GitHub issue ttdua/livespec#22.
Goal: The Shaping aggregate: from ideas and issues to approved changes.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: change-lifecycle (#21).
Capability (new spec): shaping.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The Shaping aggregate: from ideas and issues to approved changes.

### In scope (approved)

- Open from a routed message or issues; sources with versions; related issues found by search.
- Findings (confirmed, refuted, unclear) with evidence; questions.
- Structured brief; Shaping review request; on approval: changes created not started with context packages and final names; forge effects queued (labels and one comment on related issues, a new issue for each change without one).
- Decline; derived status; concurrency limit (`queued`); pack version pinned at open (`shaping.workflow_pack_version_id`).
- Pack holder source for open Shapings (blocks a project pack switch).
- List reads for the UI (`30-platform.md` §1b): `listShapings(projectId)` returns every Shaping with its derived status in one call.

### Acceptance criteria

- Approval creates every proposed change with its dependencies.
- No forge write happens before approval.
- A change without a related issue gets exactly one new issue.
- An open Shaping keeps its pinned pack version and is listed as a pack switch holder.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `change-lifecycle` #21 (must be merged first)

Unblocks: `mcp-tools-shaping` #39, `orchestrator` #44, `ui-board` #51, `ui-review-shaping-define` #53.

### Design references

- [01-workflow.md › 4. Shaping: how new work enters](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#4-shaping-how-new-work-enters)
- [20-agents.md › Shaping brief (structured record)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#shaping-brief-structured-record)
- [20-agents.md › Issues in shaping (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#issues-in-shaping-decided)
- [20-agents.md › Shaping list and page (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#shaping-list-and-page-decided)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `requests` (#23)

**Change name:** `requests` · **Module:** `workflow-core` · **Wave:** 8

### Start

Open a worktree for the change (`wt switch -c change/requests --no-cd`), start pi in it, then send:

```text
/opsx-ff requests

Context: change `requests` of the livespec workbench, GitHub issue ttdua/livespec#23.
Goal: The Request aggregate behind every review dialog.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: change-lifecycle (#21).
Capability (new spec): requests.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The Request aggregate behind every review dialog.

### In scope (approved)

- Kinds: Shaping review, Define, Plan and Ship gates, question, stuck, amendment, new dependency, scope decision.
- Required context: the ask, why now, origin, at least one resolvable evidence reference, options with consequences, what happens if not answered; refused when incomplete.
- Briefing claims linked to evidence (unsupported claims flagged).
- Answers only from the user; the recommended option is never preselected; staleness by content version; draft answers kept; a discussion thread that never answers.
- Request changes becomes an Input to the asking session; answers emit events that move the workflow.
- A Define gate or Plan gate request is refused while a finding of that phase's spec review or plan review is open, when the pack ran such a review (a phase without a review is not blocked); the gate shows every finding with its disposition, so the user never approves work with open findings (added from the `change-lifecycle` #21 brainstorm; dispositions owned by `review-findings` #25).
- List reads for the UI (`30-platform.md` §1b): `listWaiting(projectId)` and `listByItem(ref)` in one call each; a request with its evidence and briefing in one read.

### Acceptance criteria

- A request without evidence is refused.
- An answer against a stale version is refused.
- No code path lets an agent answer a request.
- A Define or Plan gate request with an open review finding of its phase is refused.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `change-lifecycle` #21 (must be merged first)

Unblocks: `units-and-evidence` #24, `ui-review-shaping-define` #53, `ui-review-plan-build` #54, `ui-review-ship` #55, `notifications` #60.

### Design references

- [01-workflow.md › Requests](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#requests)
- [10-user-and-web-ui.md › Review screens: shared rules](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#review-screens-shared-rules)
- [10-user-and-web-ui.md › 1. Required context, enforced by the application](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#1-required-context-enforced-by-the-application)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `units-and-evidence` (#24)

**Change name:** `units-and-evidence` · **Module:** `workflow-core` · **Wave:** 9

### Start

Open a worktree for the change (`wt switch -c change/units-and-evidence --no-cd`), start pi in it, then send:

```text
/opsx-ff units-and-evidence

Context: change `units-and-evidence` of the livespec workbench, GitHub issue ttdua/livespec#24.
Goal: Units, the plan lock and red/green evidence.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: change-lifecycle (#21), requests (#23).
Capability (new spec): units-and-evidence.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Units, the plan lock and red/green evidence.

### In scope (approved)

- Units: covers, scenarios, files, depends, one `Verify`, difficulty, tags, build mode with who proposed it (main agent, decider, rules).
- Plan lock with digests; amendments; `verify-red-on-base` check.
- Start and finish receipts (red then green) at commits; refuse a dirty worktree; `Livespec-Unit` trailer check.
- Unit derived status; fix-loop budget of 5 rounds per unit; unit merge trigger.
- A unit becomes `done` only when its latest review round is clean and every finding of its review rounds is closed (dispositions owned by `review-findings` #25); fixing a finding is a fix-loop round under the unit's build mode, and its `fixed` disposition cites the fix commit with a green receipt (added from the `change-lifecycle` #21 brainstorm).
- Every finish receipt emits `unit.attempt-finished` (`changeId`, `unitId`, `round`, `outcome` `green` or `red`; round 1 is the first attempt), filled by the application (catalog event added by `usage-metrics` #45).
- List reads for the UI (`30-platform.md` §1b): `listUnits(changeId)` returns every unit with status, receipts and coverage in one call, for the Plan gate and timelines.

### Acceptance criteria

- A green-on-base unit fails the plan check.
- Finishing with uncommitted changes is refused.
- A unit is done only with a green receipt at a commit on the branch.
- A unit with an open finding of any severity is not done.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `change-lifecycle` #21 (must be merged first)
- `requests` #23 (must be merged first)

Unblocks: `review-findings` #25, `mcp-tools-change` #40, `fix-loop` #43, `ui-review-plan-build` #54.

### Design references

- [01-workflow.md › Phases](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#phases)
- [01-workflow.md › Fix loop (per unit, 5 rounds)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#fix-loop-per-unit-5-rounds)
- [30-platform.md › Commits (who commits what)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#commits-who-commits-what)

Other references:

- pi-livespec specs `unit-planning`, `unit-evidence`.

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `review-findings` (#25)

**Change name:** `review-findings` · **Module:** `workflow-core` · **Wave:** 10

### Start

Open a worktree for the change (`wt switch -c change/review-findings --no-cd`), start pi in it, then send:

```text
/opsx-ff review-findings

Context: change `review-findings` of the livespec workbench, GitHub issue ttdua/livespec#25.
Goal: Review rounds, findings, verification and routing.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: units-and-evidence (#24).
Capability (new spec): review-findings.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Review rounds, findings, verification and routing.

### In scope (approved)

- Rounds at `HEAD`; subjects: whole change always, personas by tags.
- Findings (severity, location, evidence, fix) through `submit_findings` (1 to N per call, any number of calls); aggregation; verifier verdicts (refuted = disputed).
- `complete_review` closes a round with no verdict; the application derives `review-clean` from the findings, verdicts and rebuttals, and emits `review.finished` (ids from the dispatch, `unitId` only for unit-scoped reviews, findings recorded in the round).
- Routing: in a unit's files → unit reopened; needs a decision → question; out of scope → follow-up; lowered standards → critical.
- Rebuttals; the `review-clean` check; review-round cap 3.
- Which reviews run (spec, plan, unit, whole-change) is the pinned workflow pack's choice; the core adds none (a strict pack such as superpowers reviews every step, a looser one does not; the bundled agent-skills pack reviews before ship because its flow has a `review` phase). Wherever a review round ran, in any phase, it follows the same rules below; a phase where no review ran has no findings and does not block. An *advisory* reviewer only means its verdict does not block; its findings must still be closed (added from the `change-lifecycle` #21 brainstorm).
- Provide a `PhaseExitCheck` adapter for `change-lifecycle`'s `nextPhase` that reports every open finding of the review rounds that ran in the current phase.
- No orphan findings: every finding of every severity, blocking or not, must be closed with exactly one disposition: `fixed` (evidence: the commit, or the revised spec delta or plan, that fixes it; for code, a green `Verify` after that commit), `rejected` (a reason, plus the verification result when the agent chose to verify it; verifying is the agent's call), `moved-to-change` (an open change of the project that will handle it; the finding appears in that change's context), `new-change` (a new change, not started, with the finding in its context package and `dependsOn` the current change, or `followUpOf` when it is closed) or `needs-shaping` (a Shaping opened with the finding as a source). Routing proposes a disposition; it does not close the finding.
- Closing a finding does not mean the main agent fixes code itself: a `fixed` disposition comes from the normal fix work (the unit's build mode and fix loop); the main agent records the disposition.
- A re-review (round N+1) of the same subject can open only when every finding of round N is closed; a round with no findings is clean.
- `review-clean` and the open-findings read used by `change-lifecycle`'s `nextPhase` count open findings of every severity, per phase.
- List reads for the UI (`30-platform.md` §1b): `listFindings(changeId)` returns rounds and findings with verdicts and rebuttals in one call, for the Ship gate.

### Acceptance criteria

- Routing matches the rules for each finding kind.
- `review-clean` fails after any new commit until a new round.
- A non-blocking (minor or nit) finding without a disposition keeps `review-clean` failing and blocks the next round.
- `rejected` without a reason, `moved-to-change` to a closed or unknown change, and `fixed` without evidence are refused.
- Spec-review and plan-review findings, when the pack runs those reviews, follow the same closing rules as unit and whole-change review findings; a phase without a review is not blocked by the findings check.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `units-and-evidence` #24 (must be merged first)

Unblocks: `mcp-tools-change` #40, `fix-loop` #43, `ship-and-merge` #46, `ui-review-ship` #55.

### Design references

- [01-workflow.md › Phases](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#phases)

Other references:

- pi-livespec specs `review-phase`, `finding-routing`, `review-findings`.

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `inputs` (#26)

**Change name:** `inputs` · **Module:** `workflow-core` · **Wave:** 5

### Start

Open a worktree for the change (`wt switch -c change/inputs --no-cd`), start pi in it, then send:

```text
/opsx-ff inputs

Context: change `inputs` of the livespec workbench, GitHub issue ttdua/livespec#26.
Goal: The per-session Input queue that makes the workflow non-blocking.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: sqlite-store (#17), domain-contracts (#18), composition-root (#72).
Capability (new spec): inputs.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The per-session Input queue that makes the workflow non-blocking.

### In scope (approved)

- Input classes `answer`, `instruction`, `signal`, `notice`; per-session order; stored with an idempotency key.
- States queued → delivered → read → acknowledged (instructions).
- Delivery contract: steer at the next step of a running turn, wake an idle session, `notice` without waking.
- Unread Inputs are delivered again to a replacement session after a restart or a new session.
- Routing records for chat messages: decision, reason, quoted evidence, redirects.

### Acceptance criteria

- The same Input is never delivered twice.
- Unread Inputs reach the replacement session.
- A `notice` does not wake an idle session.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `sqlite-store` #17 (must be merged first)
- `domain-contracts` #18 (must be merged first)
- `composition-root` #72 (must be merged first)

Unblocks: `session-pool` #42, `orchestrator` #44, `inputs-remote-ready` #96.

### Design references

- [01-workflow.md › 9. Messages and Inputs](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#9-messages-and-inputs)
- [20-agents.md › Input while an agent is running](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#input-while-an-agent-is-running)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `references-search` (#27)

**Change name:** `references-search` · **Module:** `workflow-core` · **Wave:** 5

### Start

Open a worktree for the change (`wt switch -c change/references-search --no-cd`), start pi in it, then send:

```text
/opsx-ff references-search

Context: change `references-search` of the livespec workbench, GitHub issue ttdua/livespec#27.
Goal: References to any project item and a fuzzy search over all of them.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: sqlite-store (#17), domain-contracts (#18), composition-root (#72).
Capability (new spec): references-search.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

References to any project item and a fuzzy search over all of them.

### In scope (approved)

- Reference format (kind, id, version) with parse, format and chip encoding.
- Resolution that reports whether the item changed since the referenced version.
- FTS5 trigram index over titles and text of every item, updated from domain events in the same transaction; fuzzy title scoring; kind prefixes (`chg:`, `req:`, `u:`, ...).

### Acceptance criteria

- A search with a typo finds the item.
- The index is updated in the same transaction as the item.
- Resolving a stale reference reports the change.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `sqlite-store` #17 (must be merged first)
- `domain-contracts` #18 (must be merged first)
- `composition-root` #72 (must be merged first)

Unblocks: `mcp-tools-shaping` #39, `ui-chat` #52, `references-remote-ready` #97.

### Design references

- [20-agents.md › References and search](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#references-and-search)
- [01-workflow.md › 9. Messages and Inputs](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#9-messages-and-inputs)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `repo-workspace` (#28)

**Change name:** `repo-workspace` · **Module:** `repo-git` · **Wave:** 5

### Start

Open a worktree for the change (`wt switch -c change/repo-workspace --no-cd`), start pi in it, then send:

```text
/opsx-ff repo-workspace

Context: change `repo-workspace` of the livespec workbench, GitHub issue ttdua/livespec#28.
Goal: Clones, worktrees and the guarded push.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: domain-contracts (#18), composition-root (#72).
Capability (new spec): repo-workspace.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Clones, worktrees and the guarded push.

### In scope (approved)

- Clone to `$HOME/ls_projects/<owner>/<repo>` over HTTPS with the token passed per command (never stored in `.git/config`); reuse an existing clone with the same `origin`.
- `remote.origin.pushurl` set to `disabled://agents-cannot-push`.
- Change worktree `.worktrees/<change>` on `livespec/<change>`; unit worktree `.worktrees/<change>--<unit>` branched from the change worktree; merge a unit into the change branch; cleanup.
- Fast-forward the main clone's integration branch after a merge (`--ff-only`).
- Guarded push with an explicit URL and token; `.git/info/exclude` entries for delivered skill links.

### Acceptance criteria

- A plain `git push` from a worktree fails with the disabled URL message.
- The application push succeeds.
- A unit merge conflict is reported, not resolved silently.
- After a merge the main clone is fast-forwarded.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `domain-contracts` #18 (must be merged first)
- `composition-root` #72 (must be merged first)

Unblocks: `verify-runner` #29, `specs-export` #30, `ship-and-merge` #46, `ui-connections-projects` #50, `repo-workspace-remote-ready` #107.

### Design references

- [01-workflow.md › Worktrees](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#worktrees)
- [01-workflow.md › Agents cannot push](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#agents-cannot-push)
- [01-workflow.md › Ship, PR and merge](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#ship-pr-and-merge)
- [10-user-and-web-ui.md › Projects](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#projects)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `verify-runner` (#29)

**Change name:** `verify-runner` · **Module:** `repo-git` · **Wave:** 6

### Start

Open a worktree for the change (`wt switch -c change/verify-runner --no-cd`), start pi in it, then send:

```text
/opsx-ff verify-runner

Context: change `verify-runner` of the livespec workbench, GitHub issue ttdua/livespec#29.
Goal: Run a unit's `Verify` command and record evidence.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: repo-workspace (#28).
Capability (new spec): verify-runner.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Run a unit's `Verify` command and record evidence.

### In scope (approved)

- Run in a worktree as a background job with timeout and cancel; exit code and an output tail (max 8 KB) with known tokens redacted.
- Run on `Base` in a temporary worktree for `verify-red-on-base`, memoised.
- A command that cannot run (not found, timeout, spawn error) never counts as red.
- Results are emitted as events that become `signal` Inputs.
- For live screens (`30-platform.md` §1b): a running Verify publishes `verify.started` and throttled `verify.output { runId, tail }` events, so a timeline follows it without polling; runs of a change are listed in one read.

### Acceptance criteria

- Red, green and cannot-run are distinguished.
- Known tokens never appear in stored output.
- A red-on-base run does not touch the change worktree.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `repo-workspace` #28 (must be merged first)

Unblocks: nothing.

### Design references

- [01-workflow.md › Phases](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#phases)
- [01-workflow.md › Fix loop (per unit, 5 rounds)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#fix-loop-per-unit-5-rounds)

Other references:

- pi-livespec `docs/architecture.md` › Evidence and guards.

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `specs-export` (#30)

**Change name:** `specs-export` · **Module:** `repo-git` · **Wave:** 6

### Start

Open a worktree for the change (`wt switch -c change/specs-export --no-cd`), start pi in it, then send:

```text
/opsx-ff specs-export

Context: change `specs-export` of the livespec workbench, GitHub issue ttdua/livespec#30.
Goal: Export the durable docs into `specs/` on the change branch.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: durable-docs (#20), repo-workspace (#28).
Capability (new spec): specs-export.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Export the durable docs into `specs/` on the change branch.

### In scope (approved)

- Render the living docs plus the change's delta into `specs/` and commit `docs(specs): export <change>` with the application identity.
- Run before every push; no commit when nothing changed.
- Agents never write `specs/`.
- For live screens (`30-platform.md` §1b): an export publishes `specs.exported { changeId, sha }` after its commit.

### Acceptance criteria

- An unchanged delta produces no commit.
- The pull request diff shows the spec changes.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `durable-docs` #20 (must be merged first)
- `repo-workspace` #28 (must be merged first)

Unblocks: `ship-and-merge` #46.

### Design references

- [01-workflow.md › 11. Durable docs](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#11-durable-docs)
- [30-platform.md › Commits (who commits what)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#commits-who-commits-what)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `forge-accounts` (#31)

**Change name:** `forge-accounts` · **Module:** `forge` · **Wave:** 5

### Start

Open a worktree for the change (`wt switch -c change/forge-accounts --no-cd`), start pi in it, then send:

```text
/opsx-ff forge-accounts

Context: change `forge-accounts` of the livespec workbench, GitHub issue ttdua/livespec#31.
Goal: Forge accounts taken from `gh` and `tea`, with tokens read on demand and scopes checked.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: domain-contracts (#18), composition-root (#72).
Capability (new spec): forge-accounts.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Forge accounts taken from `gh` and `tea`, with tokens read on demand and scopes checked.

### In scope (approved)

- List GitHub accounts from `gh auth status` and Gitea logins from the `tea` config file (never run `tea`).
- Connection record: forge, host, user or login; the token is read when needed (`gh auth token -h -u`) and cached in memory for a few minutes, never stored.
- Scope check: GitHub `X-OAuth-Scopes` (`repo`, `read:org`, `workflow` when needed) with the exact `gh auth refresh` command; Gitea probe calls with instructions to create a new token.
- The fixed marker line prepended to every forge write.

### Acceptance criteria

- Switching the active `gh` account does not change a project's token.
- A missing scope yields the exact fix command.
- A token never reaches disk or the database.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `domain-contracts` #18 (must be merged first)
- `composition-root` #72 (must be merged first)

Unblocks: `forge-github` #32, `forge-gitea` #33, `ui-connections-projects` #50, `forge-accounts-remote-ready` #99.

### Design references

- [10-user-and-web-ui.md › Connections (forge accounts)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#connections-forge-accounts)
- [10-user-and-web-ui.md › Permission check](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#permission-check)
- [20-agents.md › Forge identity (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#forge-identity-decided)

Other references:

- Reuse pi-livespec `src/forge/tea-config.ts`.

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `forge-github` (#32)

**Change name:** `forge-github` · **Module:** `forge` · **Wave:** 6

### Start

Open a worktree for the change (`wt switch -c change/forge-github --no-cd`), start pi in it, then send:

```text
/opsx-ff forge-github

Context: change `forge-github` of the livespec workbench, GitHub issue ttdua/livespec#32.
Goal: The GitHub adapter of `ForgePort`.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: forge-accounts (#31).
Capability (new spec): forge-github.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The GitHub adapter of `ForgePort`.

### In scope (approved)

- Repositories the account can reach; issues: list open, search, get with comments, create, labels (create, add, remove), comment, close.
- Pull requests: create with the standard description, update, get; CI check status; squash merge; merge state.
- Marker line on every write; rate-limit handling.
- For the UI (`30-platform.md` §1b): PR and CI state changes are published as `pull-request.checks-changed` and stored by `ship-and-merge`, so no screen calls the forge per row; issue search for pickers is one call per search text.

### Acceptance criteria

- Passes the `ForgePort` contract suite against recorded fixtures.
- Every write starts with the marker line.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `forge-accounts` #31 (must be merged first)

Unblocks: `ship-and-merge` #46.

### Design references

- [01-workflow.md › 12. Forge (v1)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#12-forge-v1)
- [01-workflow.md › Ship, PR and merge](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#ship-pr-and-merge)
- [20-agents.md › Issues in shaping (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#issues-in-shaping-decided)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `forge-gitea` (#33)

**Change name:** `forge-gitea` · **Module:** `forge` · **Wave:** 6

### Start

Open a worktree for the change (`wt switch -c change/forge-gitea --no-cd`), start pi in it, then send:

```text
/opsx-ff forge-gitea

Context: change `forge-gitea` of the livespec workbench, GitHub issue ttdua/livespec#33.
Goal: The Gitea adapter of `ForgePort`, with the same surface as GitHub.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: forge-accounts (#31).
Capability (new spec): forge-gitea.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The Gitea adapter of `ForgePort`, with the same surface as GitHub.

### In scope (approved)

- Same operations as `forge-github` through the Gitea REST API.

### Acceptance criteria

- Passes the `ForgePort` contract suite against recorded fixtures.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `forge-accounts` #31 (must be merged first)

Unblocks: nothing.

### Design references

- [01-workflow.md › 12. Forge (v1)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#12-forge-v1)

Other references:

- Reuse pi-livespec `src/forge/gitea*.ts`.

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `model-pools` (#34)

**Change name:** `model-pools` · **Module:** `decider` · **Wave:** 5

### Start

Open a worktree for the change (`wt switch -c change/model-pools --no-cd`), start pi in it, then send:

```text
/opsx-ff model-pools

Context: change `model-pools` of the livespec workbench, GitHub issue ttdua/livespec#34.
Goal: The orchestrator pool and the worker pool of agents and models.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: sqlite-store (#17), domain-contracts (#18), composition-root (#72).
Capability (new spec): model-pools.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The orchestrator pool and the worker pool of agents and models.

### In scope (approved)

- Orchestrator pool: models reachable through pi-ai.
- Worker pool: ACP agents (command, args, skill delivery method), a start check (`initialize`), model discovery from `session/new` config options (category `model`) and thinking levels.
- Per model: tier, scores on the capability tags and traits, cost, `effort-change-breaks-cache` (unset by default; only models known to lose the cache are flagged), enabled.
- Concurrency limits per agent and per model; slot accounting.
- For the UI: the same events and stored state as `forge-github` (`30-platform.md` §1b).

### Acceptance criteria

- Models are discovered from a fake ACP agent.
- The `effort-change-breaks-cache` flag is seeded from pi's model registry.
- Slot limits per agent and per model are enforced.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `sqlite-store` #17 (must be merged first)
- `domain-contracts` #18 (must be merged first)
- `composition-root` #72 (must be merged first)

Unblocks: `decider-rules` #35, `session-pool` #42, `orchestrator` #44, `model-pools-remote-ready` #108.

### Design references

- [01-workflow.md › Pools and deciders](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#pools-and-deciders)
- [20-agents.md › Two pools (decided; replaces agent roles)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#two-pools-decided-replaces-agent-roles)
- [20-agents.md › Effort change and prompt cache (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#effort-change-and-prompt-cache-decided)
- [20-agents.md › Concurrency (configurable)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#concurrency-configurable)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `decider-rules` (#35)

**Change name:** `decider-rules` · **Module:** `decider` · **Wave:** 6

### Start

Open a worktree for the change (`wt switch -c change/decider-rules --no-cd`), start pi in it, then send:

```text
/opsx-ff decider-rules

Context: change `decider-rules` of the livespec workbench, GitHub issue ttdua/livespec#35.
Goal: Work profiles and the rules fallback for model, effort and build-mode decisions.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: model-pools (#34).
Capability (new spec): decider-rules.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Work profiles and the rules fallback for model, effort and build-mode decisions.

### In scope (approved)

- Work profiles (tags and weights) for Shapings, changes, units and session kinds; `fit = Σ weight × score / Σ weight` with a threshold (0.6).
- Model choice by the mode's tier policy and target tier mix; reviewer and verifier avoid the implementer's model.
- Effort from the work profile with the risk floor (`high`) and the ceiling (`xhigh`).
- Build mode per unit (subagent when 3+ units, difficulty ≥ medium, context ≥ 60% or the main model does not fit).
- Fix-loop constraints: round 4 only higher tiers; round 5 `max`.
- Pure functions, no I/O.

### Acceptance criteria

- Table-driven tests for each rule.
- Rules never run when a decider answered (enforced by the caller contract).

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `model-pools` #34 (must be merged first)

Unblocks: `decider-system-one` #36.

### Design references

- [20-agents.md › Work profiles: tags on work, matched against tags on models (proposal)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#work-profiles-tags-on-work-matched-against-tags-on-models-proposal)
- [20-agents.md › Effort and mode, aligned with pi-jev-pilot (decided; supersedes the effort and mode tables above)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#effort-and-mode-aligned-with-pi-jev-pilot-decided-supersedes-the-effort-and-mode-tables-above)
- [01-workflow.md › Choosing](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#choosing)
- [01-workflow.md › Fix loop (per unit, 5 rounds)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#fix-loop-per-unit-5-rounds)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `decider-system-one` (#36)

**Change name:** `decider-system-one` · **Module:** `decider` · **Wave:** 7

### Start

Open a worktree for the change (`wt switch -c change/decider-system-one --no-cd`), start pi in it, then send:

```text
/opsx-ff decider-system-one

Context: change `decider-system-one` of the livespec workbench, GitHub issue ttdua/livespec#36.
Goal: The global decider list (Jev and System One compatible deciders) in front of the rules.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: decider-rules (#35).
Capability (new spec): decider-system-one.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The global decider list (Jev and System One compatible deciders) in front of the rules.

### In scope (approved)

- Entries: URL, model, API key variable name, timeout; strategy `ordered`, `round-robin` or `random`; rules always last.
- Requests carry the context of the workflow (work profile, mode and target mix, risk, attempts, models tried, eligible candidates with tier, scores and cost, allowed effort `low…xhigh`); the answer is final when valid.
- Answer validation (an offered candidate and an offered effort); otherwise the next entry, then rules.
- Decisions recorded with the entry that answered; every decision emits `decider.decided` (`decision` `session`, `effort`, `build-mode` or `scoring`, the answering `entry` or `rules`, and `failedEntries`), filled by the application (catalog event added by `usage-metrics` #45).
- Model scoring requests (tier, tag scores, traits), overridable by the user; build-mode questions per unit; effort re-decision for long sessions.
- List reads for the UI (`30-platform.md` §1b): the decider list with its strategy and the recorded decisions of a change in one call each.

### Acceptance criteria

- A timeout falls through to the next entry, then to rules.
- An answer naming a model that was not offered is rejected.
- No rule runs before or after a valid answer.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `decider-rules` #35 (must be merged first)

Unblocks: `ui-settings-pools` #58.

### Design references

- [20-agents.md › Decider list (decided, global)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#decider-list-decided-global)
- [20-agents.md › Jev decides; rules are only the fallback (decided; overrides the rule steps above when a decider answers)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#jev-decides-rules-are-only-the-fallback-decided-overrides-the-rule-steps-above-when-a-decider-answers)
- [20-agents.md › Model scoring](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#model-scoring)

Other references:

- pi-jev-pilot `docs/jev-contract.md`, `docs/jev-questions.md`.

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `pi-acp` (#37)

**Change name:** `pi-acp` · **Module:** `agents` · **Wave:** 0

### Start

Open a worktree for the change (`wt switch -c change/pi-acp --no-cd`), start pi in it, then send:

```text
/opsx-ff pi-acp

Context: change `pi-acp` of the livespec workbench, GitHub issue ttdua/livespec#37.
Goal: Rust ACP adapter for pi, rewritten from naicoi92/buzz-pi-acp, shipped as its own binary.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there.
No dependencies.
Capability (new spec): pi-acp.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Rust ACP adapter for pi, rewritten from naicoi92/buzz-pi-acp, shipped as its own binary.

### In scope (approved)

- One `pi --mode rpc` process per ACP session; `session/new`, `session/resume` (load), `session/close`; respawn and resume after a pi crash.
- Streaming: message chunks, thoughts, tool calls with structured diffs.
- `mcpServers` from `session/new` reach pi through a small bundled pi extension that calls `pi.registerMcpServer` (replaces buzz-pi-acp's `pi-acp-mcp` package).
- Per-session tool allowlist and skill paths passed in `_meta`, mapped to pi `--tools` and `--skill`.
- Config options: `model` (`provider/id`) and `thinkingLevel` (category `thought_level`); a thinking change between steps is applied without restarting the session.
- Usage per turn (tokens, cache read and write) reported to the client.
- Every `extension_ui_request` (select, confirm, input, editor) is cancelled at once and reported as a warning; no interactive tool is ever offered.
- Release binaries for macOS (arm64, x64) and Linux (x64, arm64, static).

### Out of scope

- ACP v2 (later).
- Windows.

### Acceptance criteria

- Hermetic tests with a fake pi binary replaying JSONL fixtures (as buzz-pi-acp).
- An MCP server passed in `session/new` is callable from pi.
- A tool outside the allowlist is not offered to the model.
- A `thought_level` change between steps takes effect on the next step in the same session.
- An extension UI request is cancelled and surfaced as a warning.

### Open questions for the brainstorm

- Repository location: `crates/pi-acp` in this repository (Cargo workspace) or a separate repository.

### Dependencies

- None: can start now.

Unblocks: `observability` #73.

### Design references

- [20-agents.md › The workbench model](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#the-workbench-model)
- [30-platform.md › 3. No tool may need a UI](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#3-no-tool-may-need-a-ui)
- [30-platform.md › 2b. Tools and MCP servers the runtime brings (proposal)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#2b-tools-and-mcp-servers-the-runtime-brings-proposal)
- [20-agents.md › Effort changes inside a session (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#effort-changes-inside-a-session-decided)
- [30-platform.md › Delivery without manual installation](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#delivery-without-manual-installation)

Other references:

- https://github.com/naicoi92/buzz-pi-acp (ADR 0002, 0004, 0005)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `mcp-server` (#38)

**Change name:** `mcp-server` · **Module:** `agents` · **Wave:** 5

### Start

Open a worktree for the change (`wt switch -c change/mcp-server --no-cd`), start pi in it, then send:

```text
/opsx-ff mcp-server

Context: change `mcp-server` of the livespec workbench, GitHub issue ttdua/livespec#38.
Goal: The livespec MCP server and the role-scoped tool registry.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: domain-contracts (#18), composition-root (#72).
Capability (new spec): mcp-server.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The livespec MCP server and the role-scoped tool registry.

### In scope (approved)

- `@modelcontextprotocol/sdk` streamable HTTP on `127.0.0.1`, served by the app.
- Session tokens bound to project, Shaping or change, role and task.
- Tool registry: modules register tools with Valibot schemas and the roles allowed; every call validated against the arguments schema and a state hook; tools appear as `mcp__livespec__<name>`.
- No tool may declare an answer, approval or outcome parameter (registry check).
- Item tools: a registry helper for tools that take 1 to N items, validating each item on its own and returning one result per item (stored or refused with the reason).
- Shared read tools `get_status`, `read_item`, `search_project`, `read_forge` wired to ports.
- Call audit log.

### Acceptance criteria

- A token for one role cannot call another role's tool.
- A tool with an answer-like parameter cannot be registered.
- An item tool called with valid and invalid items stores the valid ones and returns a reason for each invalid one.
- The read tools work against the fakes.

### Provides to later changes

The registry API that `mcp-tools-*`, `orchestrator` and `session-pool` use.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `domain-contracts` #18 (must be merged first)
- `composition-root` #72 (must be merged first)

Unblocks: `mcp-tools-shaping` #39, `mcp-tools-change` #40, `session-pool` #42.

### Design references

- [30-platform.md › 2. livespec tools per session](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#2-livespec-tools-per-session)
- [30-platform.md › Shared read tools (every session)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#shared-read-tools-every-session)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `mcp-tools-shaping` (#39)

**Change name:** `mcp-tools-shaping` · **Module:** `agents` · **Wave:** 9

### Start

Open a worktree for the change (`wt switch -c change/mcp-tools-shaping --no-cd`), start pi in it, then send:

```text
/opsx-ff mcp-tools-shaping

Context: change `mcp-tools-shaping` of the livespec workbench, GitHub issue ttdua/livespec#39.
Goal: The Shaping agent's livespec tools.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: mcp-server (#38), shaping (#22), references-search (#27).
Capability (new spec): mcp-tools-shaping.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The Shaping agent's livespec tools.

### In scope (approved)

- `record_findings` (1 to N per call), `ask_question`, `submit_shaping_brief`, `dispatch_subagent` (scouts only), `acknowledge_message`, `report_progress`, wired to Shaping and Requests.

### Acceptance criteria

- Each tool refuses calls the Shaping's state does not allow.
- A brief missing required fields is refused.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `mcp-server` #38 (must be merged first)
- `shaping` #22 (must be merged first)
- `references-search` #27 (must be merged first)

Unblocks: nothing.

### Design references

- [30-platform.md › Shaping agent](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#shaping-agent)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `mcp-tools-change` (#40)

**Change name:** `mcp-tools-change` · **Module:** `agents` · **Wave:** 11

### Start

Open a worktree for the change (`wt switch -c change/mcp-tools-change --no-cd`), start pi in it, then send:

```text
/opsx-ff mcp-tools-change

Context: change `mcp-tools-change` of the livespec workbench, GitHub issue ttdua/livespec#40.
Goal: The main agent's and subagents' livespec tools.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: mcp-server (#38), units-and-evidence (#24), review-findings (#25), durable-docs (#20).
Capability (new spec): mcp-tools-change.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The main agent's and subagents' livespec tools.

### In scope (approved)

- Main agent: `write_change_document`, `edit_spec_delta`, `write_plan`, `request_unit_amendment`, `start_unit`, `finish_unit`, `dispatch_subagent`, `send_note_to_subagent`, `request_gate`, `ask_question`, `report_stuck`, `request_dependency`, `rebut_findings`, `close_findings`, `request_finding_decision`, `write_durable_docs_table`, `acknowledge_message`, `report_progress`, `hand_back_message`.
- Subagents: `record_scout_findings`, `submit_scout_result`, `submit_unit_report`, `ask_parent`, `submit_findings`, `complete_review`, `submit_verdicts`.
- Item tools (`edit_spec_delta`, `rebut_findings`, `close_findings`, `write_durable_docs_table`, `record_scout_findings`, `submit_findings`, `submit_verdicts`) take 1 to N items, may be called any number of times, and answer each item on its own.
- State validation per phase kind (for example `start_unit` only in a `build` phase).
- Review tools over the `@livespec/reviews` service (#25); the tools only call it, every rule lives in the service:
  - `dispatch_subagent` with role `reviewer` opens the round (`openRound`: subject whole change or one unit, optional persona, advisory flag from the pack's subagent policy) before the reviewer session starts, and passes the round id in the reviewer's binding; a refusal (`round-open`, `previous-round-open-findings`, `review-rounds-exhausted` with its Stuck request id) is the tool's answer.
  - `submit_findings` (reviewer): 1 to N findings, each severity `critical | major | minor | nit`, category `defect | decision | out-of-scope | lowered-standards`, title, location (repository-relative file path with an optional line, or a reference), evidence and suggested fix; the round comes from the binding.
  - `complete_review` (reviewer): optional one-line summary; no verdict.
  - `submit_verdicts` (verifier): 1 to N items, each a finding id, `verdict` (`confirmed` or `refuted`) and a reason; a later verdict replaces the earlier one. The key is `verdict`, not `outcome` (the registry refuses `outcome` keys).
  - `rebut_findings` (main): 1 to N items, each a finding id and evidence; a rebuttal never closes a finding.
  - `close_findings` (main): 1 to N items, each a finding id and one disposition the agent may record: `fixed` (a commit covered by a green merged unit receipt, or a revised spec item or plan unit reference), `rejected` (reason, optional verification), `moved-to-change` (an open change of the project, found with `search_project`, and a reason). `new-change` and `needs-shaping` are refused (`user-decision-required`): only the user's answer creates them.
  - `request_finding_decision` (main): one open finding with no handling change, a reason it is not fixed here, a proposed change name, a Shaping title, a consequence per option and an optional recommended option; opens a blocking `scope-decision` request with the options fix here, new change, Shaping and skip.
- `get_status` adds, for a change: its open findings per phase (severity, route, verdict, pending decision), the findings linked to it from other changes (`incomingFindings`), and, for the project, the deferred findings with their target's live status and a `handoff-lost` flag (`listDeferredFindings`), so an agent answers "what is still open, why, who handles it and when" without asking.

### Acceptance criteria

- Every tool is refused outside the phase kinds that allow it.
- No tool takes an answer or outcome.
- Every review tool is a thin call to the reviews service and returns its per-item answers unchanged; `close_findings` refuses `new-change` and `needs-shaping` with `user-decision-required`.
- `submit_verdicts` accepts 1 to N verdicts and answers each on its own.
- `get_status` of a change lists its open findings, its incoming findings and the project's deferred findings with their target's status.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `mcp-server` #38 (must be merged first)
- `units-and-evidence` #24 (must be merged first)
- `review-findings` #25 (must be merged first)
- `durable-docs` #20 (must be merged first)

Unblocks: `spec-init` #48.

### Design references

- [30-platform.md › Change main agent](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#change-main-agent)
- [30-platform.md › Subagents](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#subagents)
- [30-platform.md › Commits (who commits what)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#commits-who-commits-what)

Other references:

- `review-findings` change artifacts (#25): `openspec/changes/review-findings/` (spec `review-findings`, design D5–D9).

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `role-prompts` (#41)

**Change name:** `role-prompts` · **Module:** `agents` · **Wave:** 7

### Start

Open a worktree for the change (`wt switch -c change/role-prompts --no-cd`), start pi in it, then send:

```text
/opsx-ff role-prompts

Context: change `role-prompts` of the livespec workbench, GitHub issue ttdua/livespec#41.
Goal: Role prompts with stable prefixes for the prompt cache.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: domain-contracts (#18), workflow-packs (#61).
Capability (new spec): role-prompts.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Role prompts with stable prefixes for the prompt cache.

### In scope (approved)

- Assembly order: role → protocol → pack skills → project shared skills → task; nothing that varies before the task.
- Protocol: untrusted data, no interactive tools, ask only through requests, never push, commit rules, use `get_status` each turn.
- Prompts for orchestrator (routing), Shaping, main agent, scout, implementer, reviewer personas, verifier; the task packet format.
- Versioned prompts.

### Acceptance criteria

- Same role, model and pack give a byte-identical prefix.
- Only the task section varies between two tasks of one role.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `domain-contracts` #18 (must be merged first)
- `workflow-packs` #61 (must be merged first)

Unblocks: `orchestrator` #44.

### Design references

- [20-agents.md › Session reuse and prompt cache (decided direction)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#session-reuse-and-prompt-cache-decided-direction)
- [30-platform.md › 3. No tool may need a UI](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#3-no-tool-may-need-a-ui)
- [20-agents.md › Revised routing proposal (replaces the "Orchestrator routing" table above)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#revised-routing-proposal-replaces-the-orchestrator-routing-table-above)
- [01-workflow.md › Requests](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#requests)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `session-pool` (#42)

**Change name:** `session-pool` · **Module:** `session-pool` · **Wave:** 7

### Start

Open a worktree for the change (`wt switch -c change/session-pool --no-cd`), start pi in it, then send:

```text
/opsx-ff session-pool

Context: change `session-pool` of the livespec workbench, GitHub issue ttdua/livespec#42.
Goal: Agent sessions over ACP: creation, slots, Input delivery, effort, resume.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: inputs (#26), model-pools (#34), mcp-server (#38), skill-library (#62), mcp-library (#63).
Capability (new spec): session-pool.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Agent sessions over ACP: creation, slots, Input delivery, effort, resume.

### In scope (approved)

- ACP client (`@agentclientprotocol/sdk`): spawn the agent, `initialize` without elicitation, file system or terminal capabilities; `session/new` with the worktree as cwd, `mcpServers` (livespec + project servers), `_meta` (tool allowlist, skills), model and `thought_level`.
- Session creation through `DeciderPort`; slots (total, per agent, per model, one reserved for the user, wakes before launches, warm-cache preference).
- Input delivery: steer at the next step, idempotent, delivered and read recorded.
- Effort change between steps only for models not flagged `effort-change-breaks-cache`.
- `session/request_permission` answered by policy (allow inside the worktree, deny otherwise), recorded.
- Resume after restart; Interrupt; stop; usage capture.
- List reads for the UI (`30-platform.md` §1b): sessions of a change or Shaping with their state in one call from the store (the UI never calls `AgentSessionPort.state` per session), and an activity cursor per session for live views.

### Acceptance criteria

- Against a fake ACP agent: an Input reaches a running session at its next step.
- A restart resumes sessions and delivers unread Inputs once.
- An effort change is not sent to a model flagged `effort-change-breaks-cache`.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `inputs` #26 (must be merged first)
- `model-pools` #34 (must be merged first)
- `mcp-server` #38 (must be merged first)
- `skill-library` #62 (must be merged first)
- `mcp-library` #63 (must be merged first)

Unblocks: `fix-loop` #43, `ui-timelines` #56.

### Design references

- [01-workflow.md › 10. Sessions and models](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#10-sessions-and-models)
- [01-workflow.md › Prompt cache](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#prompt-cache)
- [20-agents.md › Input while an agent is running](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#input-while-an-agent-is-running)
- [20-agents.md › Interrupt](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#interrupt)
- [30-platform.md › 3. No tool may need a UI](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#3-no-tool-may-need-a-ui)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `fix-loop` (#43)

**Change name:** `fix-loop` · **Module:** `session-pool` · **Wave:** 11

### Start

Open a worktree for the change (`wt switch -c change/fix-loop --no-cd`), start pi in it, then send:

```text
/opsx-ff fix-loop

Context: change `fix-loop` of the livespec workbench, GitHub issue ttdua/livespec#43.
Goal: Subagent dispatch for build and review, with the 5-round fix loop.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: session-pool (#42), units-and-evidence (#24), review-findings (#25).
Capability (new spec): fix-loop.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Subagent dispatch for build and review, with the 5-round fix loop.

### In scope (approved)

- Implementer subagents per unit in their unit worktree, by build mode.
- Rounds 1–3 resume the implementer; round 4 a fresh session limited to higher tiers (highest allowed tier with `xhigh` when already at the top); round 5 `max`, set directly; then a Stuck request.
- A fresh reviewer session for every re-review; scoped re-review of the fix diff.
- Reviewer and verifier dispatch in the review phase; stop subagents whose task no longer holds.

### Acceptance criteria

- Round numbers drive session reuse, tier and effort exactly as the table.
- Each round's finish receipt carries its round number into `unit.attempt-finished`.
- After round 5 a Stuck request exists and no new round starts.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `session-pool` #42 (must be merged first)
- `units-and-evidence` #24 (must be merged first)
- `review-findings` #25 (must be merged first)

Unblocks: nothing.

### Design references

- [01-workflow.md › Fix loop (per unit, 5 rounds)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#fix-loop-per-unit-5-rounds)
- [20-agents.md › Fix loop and escalation (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#fix-loop-and-escalation-decided)

Other references:

- Superpowers `subagent-driven-development` › references/fix-loop.md.

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `orchestrator` (#44)

**Change name:** `orchestrator` · **Module:** `orchestrator` · **Wave:** 9

### Start

Open a worktree for the change (`wt switch -c change/orchestrator --no-cd`), start pi in it, then send:

```text
/opsx-ff orchestrator

Context: change `orchestrator` of the livespec workbench, GitHub issue ttdua/livespec#44.
Goal: The per-project orchestrator on pi-durable.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: inputs (#26), model-pools (#34), shaping (#22), change-lifecycle (#21), role-prompts (#41).
Capability (new spec): orchestrator.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The per-project orchestrator on pi-durable.

### In scope (approved)

- pi-durable harness on the shared SQLite file (prefix `pi_`), one conversation per project, model from the orchestrator pool.
- In-process tools: `route_message`, `post_chat_message`, `run_user_command`, `request_scope_decision`, plus the shared read tools.
- Routing skill: `reply`, `command`, `attach` (explicit reference, verbatim), `shape`; similar topic never attaches.
- Woken by user messages and change reports (relays); notices injected without waking; never waits.
- Writes every chat message to the user; main agents only acknowledge.
- List reads for the UI (`30-platform.md` §1b): chat messages of a project paged by cursor, with their routing records and widget references, in one call.

### Acceptance criteria

- Every user message gets exactly one routing record.
- A forwarded message reaches the change verbatim.
- The orchestrator has no code, shell or edit tool.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `inputs` #26 (must be merged first)
- `model-pools` #34 (must be merged first)
- `shaping` #22 (must be merged first)
- `change-lifecycle` #21 (must be merged first)
- `role-prompts` #41 (must be merged first)

Unblocks: `ui-chat` #52.

### Design references

- [01-workflow.md › 9. Messages and Inputs](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#9-messages-and-inputs)
- [20-agents.md › Chat messages (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#chat-messages-decided)
- [20-agents.md › Revised routing proposal (replaces the "Orchestrator routing" table above)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#revised-routing-proposal-replaces-the-orchestrator-routing-table-above)
- [30-platform.md › Orchestrator](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#orchestrator)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `usage-metrics` (#45)

**Change name:** `usage-metrics` · **Module:** `usage` · **Wave:** 5

### Start

Open a worktree for the change (`wt switch -c change/usage-metrics --no-cd`), start pi in it, then send:

```text
/opsx-ff usage-metrics

Context: change `usage-metrics` of the livespec workbench, GitHub issue ttdua/livespec#45.
Goal: Usage records, prices and workflow metrics.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: sqlite-store (#17), domain-contracts (#18), composition-root (#72).
Capability (new spec): usage-metrics.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Usage records, prices and workflow metrics.

### In scope (approved)

- Per-step records: agent, model, tier, effort, input, output, cache read and write tokens, duration, decider entry; attributed to project, Shaping or change, unit, role and session.
- Prices from pi's model registry, with user overrides and alias mapping; unpriced models shown as such.
- Aggregates by day, provider, model, tier, role, project, change and phase.
- Workflow metrics: cost per change and per merged change, per unit and per fix round, first-attempt green rate, rounds per unit, stuck count, findings per review, cache hit rate and cache loss after effort changes, decider answers and fallbacks, tier mix vs target, time per phase and waiting for the user.
- Retention 92 days by default.

### Out of scope

- Subscription limits (after v1).

### Acceptance criteria

- Totals equal the sum of their rows.
- An unpriced model is never counted as zero cost.
- Records older than the retention are removed.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `sqlite-store` #17 (must be merged first)
- `domain-contracts` #18 (must be merged first)
- `composition-root` #72 (must be merged first)

Unblocks: `ui-usage` #59, `usage-remote-ready` #100.

### Design references

- [10-user-and-web-ui.md › Usage and metrics (proposal, modelled on t3code's Usage page)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#usage-and-metrics-proposal-modelled-on-t3codes-usage-page)

Other references:

- t3code Usage: https://t3.codes/docs/usage

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ship-and-merge` (#46)

**Change name:** `ship-and-merge` · **Module:** `flows` · **Wave:** 11

### Start

Open a worktree for the change (`wt switch -c change/ship-and-merge --no-cd`), start pi in it, then send:

```text
/opsx-ff ship-and-merge

Context: change `ship-and-merge` of the livespec workbench, GitHub issue ttdua/livespec#46.
Goal: Ship gate to merged change, end to end.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: specs-export (#30), forge-github (#32), review-findings (#25), repo-workspace (#28).
Capability (new spec): ship-and-merge.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Ship gate to merged change, end to end.

### In scope (approved)

- On Ship gate approval: export `specs/`, push, open the PR (standard description, `Refs` linked issues, marker line).
- Watch CI; the Merge command is enabled when every required check passed, with a warning when there is no CI; confirmation required; always squash.
- After merge: new durable doc versions, issues whose changes are all merged closed with one comment, branch and worktrees removed, main clone fast-forwarded, dependent changes `ready`.
- Abandon: close the PR, remove labels from issues with a one-line comment.
- PR and CI state per change is stored from `pull-request.checks-changed`, so the board and the Ship gate read it from the store in one query, never through per-PR forge calls (`30-platform.md` §1b).

### Acceptance criteria

- Merge is refused while a required check is failing or pending.
- After merge the next change's worktree starts from the merged code.
- An issue with another open change stays open.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `specs-export` #30 (must be merged first)
- `forge-github` #32 (must be merged first)
- `review-findings` #25 (must be merged first)
- `repo-workspace` #28 (must be merged first)

Unblocks: `fix-without-spec-change` #47, `ui-review-ship` #55.

### Design references

- [01-workflow.md › Ship, PR and merge](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#ship-pr-and-merge)
- [01-workflow.md › 12. Forge (v1)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#12-forge-v1)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `fix-without-spec-change` (#47)

**Change name:** `fix-without-spec-change` · **Module:** `flows` · **Wave:** 12

### Start

Open a worktree for the change (`wt switch -c change/fix-without-spec-change --no-cd`), start pi in it, then send:

```text
/opsx-ff fix-without-spec-change

Context: change `fix-without-spec-change` of the livespec workbench, GitHub issue ttdua/livespec#47.
Goal: The change kind for work that changes no durable doc.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ship-and-merge (#46).
Capability (new spec): fix-without-spec-change.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The change kind for work that changes no durable doc.

### In scope (approved)

- Builds on a change created by `change-lifecycle` with a base name and a context package; there is no change kind.
- Tools refuse any durable-doc delta for this kind; no size limit.
- Flow: implement → `Verify` and review pass → PR → CI → merge.
- Converts into a normal change when a spec change turns out to be needed.

### Acceptance criteria

- A spec delta is refused.
- Conversion keeps commits and history.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ship-and-merge` #46 (must be merged first)

Unblocks: nothing.

### Design references

- [01-workflow.md › 6. Fix without a spec change](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#6-fix-without-a-spec-change)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `spec-init` (#48)

**Change name:** `spec-init` · **Module:** `flows` · **Wave:** 12

### Start

Open a worktree for the change (`wt switch -c change/spec-init --no-cd`), start pi in it, then send:

```text
/opsx-ff spec-init

Context: change `spec-init` of the livespec workbench, GitHub issue ttdua/livespec#48.
Goal: Initialise or regenerate the durable docs from the codebase as a change.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: durable-docs (#20), change-lifecycle (#21), mcp-tools-change (#40).
Capability (new spec): spec-init.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Initialise or regenerate the durable docs from the codebase as a change.

### In scope (approved)

- Builds on a change created by `change-lifecycle` with a base name and a context package; there is no change kind.
- A template context package (existing specs are evidence, not authority; the code decides; disagreements are drift findings).
- Repeatable: name `spec-init-<YYYYMMDD>` with suffixes; at most one open per project ("Init specs" opens it).
- Entry points: offered once when a project is added (`ui-connections-projects`); afterwards "Init specs" sits in the project settings next to the project's maintenance actions (`ui-settings-library`), not on the board.
- Define = capability map approved by the user; docs per capability with scouts; documentation units verified by the validator; review; ship.
- On merge every durable doc gets a new version and `specs/` is exported.

### Acceptance criteria

- A second "Init specs" while one is open opens the existing change.
- Names never collide across runs.

### Open questions for the brainstorm

- A change has no kind (`change-lifecycle`): which recorded fact identifies the open spec-init change of a project (for example the base name stored at creation), so a second "Init specs" finds it.

### Dependencies

- `durable-docs` #20 (must be merged first)
- `change-lifecycle` #21 (must be merged first)
- `mcp-tools-change` #40 (must be merged first)

Unblocks: nothing.

### Design references

- [01-workflow.md › 7. Spec init](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#7-spec-init)
- [20-agents.md › Spec init as a change (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#spec-init-as-a-change-decided)

Other references:

- pi-superspec `/opsx-generate-specs` for the investigation steps.

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-shell-dialogs` (#49)

**Change name:** `ui-shell-dialogs` · **Module:** `web-ui` · **Wave:** 5

### Start

Open a worktree for the change (`wt switch -c change/ui-shell-dialogs --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-shell-dialogs

Context: change `ui-shell-dialogs` of the livespec workbench, GitHub issue ttdua/livespec#49.
Goal: The UI shell and the two-panel dialog system.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: app-daemon (#16), composition-root (#72).
Capability (new spec): ui-shell-dialogs.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The UI shell and the two-panel dialog system.

### In scope (approved)

- Layout: project navigation (`Shapings | Changes | Specs`), the waiting-for-you badge.
- Dialogs: main panel + related panel grouped by relation; a stack with breadcrumb; `Esc` closes the top one; each dialog keeps its state; draft answers persist; every stack has a URL; a "content changed" banner.
- `query.live` wiring and `.reconnect()` from `form` / `command`.
- shadcn-svelte + Tailwind CSS 4 design tokens; keyboard shortcut infrastructure.

### Acceptance criteria

- Closing the top dialog restores the one below exactly.
- Reloading a deep link reopens the same stack.
- Live updates arrive without polling.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `app-daemon` #16 (must be merged first)
- `composition-root` #72 (must be merged first)

Unblocks: `ui-connections-projects` #50, `ui-board` #51, `ui-chat` #52, `ui-review-shaping-define` #53, `ui-review-plan-build` #54, `ui-review-ship` #55, `ui-timelines` #56, `ui-specs-view` #57, `ui-settings-pools` #58, `ui-usage` #59, `ui-settings-library` #64, `web-remote-platform` #103, `ui-shell-dialogs-remote-ready` #109.

### Design references

- [10-user-and-web-ui.md › 5. Dialog stack (decided; supersedes the peek panel)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#5-dialog-stack-decided-supersedes-the-peek-panel)
- [10-user-and-web-ui.md › 6. One dialog layout for every item (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#6-one-dialog-layout-for-every-item-decided)
- [30-platform.md › 1. Tech stack](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1-tech-stack)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-connections-projects` (#50)

**Change name:** `ui-connections-projects` · **Module:** `web-ui` · **Wave:** 8

### Start

Open a worktree for the change (`wt switch -c change/ui-connections-projects --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-connections-projects

Context: change `ui-connections-projects` of the livespec workbench, GitHub issue ttdua/livespec#50.
Goal: First run, connections and projects.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-shell-dialogs (#49), project-settings (#19), forge-accounts (#31), repo-workspace (#28), forge-accounts-remote-ready (#99), repo-workspace-remote-ready (#107), ui-shell-dialogs-remote-ready (#109).
Capability (new spec): ui-connections-projects.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

First run, connections and projects.

### In scope (approved)

- Environment check (`git`) with fix commands; checking `pi` and `pi-acp` belongs to the agents settings (`ui-settings-pools`).
- Connections: connect a GitHub or Gitea account from `gh` / `tea`, scope check with fix commands, "Check again".
- Project list; add a project (connection, repository search with the user's push and issue permission per repository, orchestrator model, clone); offer spec init right after the first clone (enabled once `spec-init` ships). A failed or cancelled clone removes the project it added.
- Remote functions (`30-platform.md` §1b): `getConnections()` is one `query` returning every connection with its stored scope report (`forge-accounts-remote-ready`), so the list makes no forge call; Check again is a `command` that `.set`s that connection; `getProjects()` is one `query`; Add project is a `form` with a preflight schema; repository search is a `query` per search text; the environment check is one `query`.
- Add project shows clone progress from `project.clone-progress` through one `query.live` and offers Cancel (`repo-workspace-remote-ready`); connections follow `forge.connection-changed`.

### Acceptance criteria

- A missing scope shows the exact fix command.
- Adding a project clones it to the projects root.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-shell-dialogs` #49 (must be merged first)
- `project-settings` #19 (must be merged first)
- `forge-accounts` #31 (must be merged first)
- `repo-workspace` #28 (must be merged first)
- `forge-accounts-remote-ready` #99 (must be merged first)
- `repo-workspace-remote-ready` #107 (must be merged first)
- `ui-shell-dialogs-remote-ready` #109 (must be merged first)

Unblocks: nothing.

### Design references

- [10-user-and-web-ui.md › Opening the app](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#opening-the-app)
- [10-user-and-web-ui.md › Connections (forge accounts)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#connections-forge-accounts)
- [10-user-and-web-ui.md › Projects](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#projects)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-board` (#51)

**Change name:** `ui-board` · **Module:** `web-ui` · **Wave:** 9

### Start

Open a worktree for the change (`wt switch -c change/ui-board --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-board

Context: change `ui-board` of the livespec workbench, GitHub issue ttdua/livespec#51.
Goal: The project board: Shapings and Changes lists.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-shell-dialogs (#49), shaping (#22), change-lifecycle (#21), ui-shell-dialogs-remote-ready (#109).
Capability (new spec): ui-board.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The project board: Shapings and Changes lists.

### In scope (approved)

- Shapings grouped by status; Changes grouped by phase of each change's pack; Fixes and Closed folded.
- Row: waiting-for-you dot, name, issues, one status line with every reason, time since the last change.
- Start and Pause actions ("Init specs" lives in the project settings, `ui-settings-library`).
- Remote functions (`30-platform.md` §1b): `getBoard(projectId)` is one `query` returning every Shaping and change row with its status reasons, issues and times; one `query.live` per project yields a board version and the hook calls `getBoard(...).refresh()` when it changes; Start and Pause are `command`s that refresh the board in the same request, with `withOverride` on the clicked row; a request-count test renders 1 and 20 rows with the same number of requests.

### Acceptance criteria

- Rows update live.
- Rows waiting for the user come first in their group.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-shell-dialogs` #49 (must be merged first)
- `shaping` #22 (must be merged first)
- `change-lifecycle` #21 (must be merged first)
- `ui-shell-dialogs-remote-ready` #109 (must be merged first)

Unblocks: nothing.

### Design references

- [10-user-and-web-ui.md › Project board (task list)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#project-board-task-list)
- [20-agents.md › Shaping list and page (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#shaping-list-and-page-decided)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-chat` (#52)

**Change name:** `ui-chat` · **Module:** `web-ui` · **Wave:** 10

### Start

Open a worktree for the change (`wt switch -c change/ui-chat --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-chat

Context: change `ui-chat` of the livespec workbench, GitHub issue ttdua/livespec#52.
Goal: The project chat dialog.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-shell-dialogs (#49), references-search (#27), orchestrator (#44), inputs-remote-ready (#96), references-remote-ready (#97), ui-shell-dialogs-remote-ready (#109).
Capability (new spec): ui-chat.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The project chat dialog.

### In scope (approved)

- Main panel: conversation, live widgets, `@` references with fuzzy search, where each message was routed with a one-action redirect, an issues picker to send open issues.
- Related panel: waiting for you, running now, items referenced in the conversation.
- Remote functions (`30-platform.md` §1b): `getMessages(projectId, cursor)` is one paged `query` with each message's routing record (`RoutingLog.list`, `inputs-remote-ready`); one `query.live` per project yields the latest message id and widget versions; widgets and `@` chips resolve through one `query.batch` over `ReferenceSearch.resolveMany` (`references-remote-ready`); sending is a `form` that refreshes the page in the same request; a redirect is a `command` with `withOverride`; `@` search is a `query` per search text.

### Acceptance criteria

- Widgets show the current state of their item.
- A redirect is recorded and the message re-routed.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-shell-dialogs` #49 (must be merged first)
- `references-search` #27 (must be merged first)
- `orchestrator` #44 (must be merged first)
- `inputs-remote-ready` #96 (must be merged first)
- `references-remote-ready` #97 (must be merged first)
- `ui-shell-dialogs-remote-ready` #109 (must be merged first)

Unblocks: nothing.

### Design references

- [10-user-and-web-ui.md › 7. The project chat is a dialog (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#7-the-project-chat-is-a-dialog-decided)
- [10-user-and-web-ui.md › Chat widgets](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#chat-widgets)
- [20-agents.md › References and search](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#references-and-search)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-request-frame` (#249)

**Change name:** `ui-request-frame` · **Module:** `web-ui` · **Wave:** 11

### Start

Open a worktree for the change (`wt switch -c change/ui-request-frame --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-request-frame

Context: change `ui-request-frame` of the livespec workbench, GitHub issue ttdua/livespec#249.
Goal: The common request frame, the `request` dialog kind and the Question dialog.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-shell-dialogs (#49), requests (#23), ui-chat (#52), ui-shell-dialogs-remote-ready (#109), user-journeys (#120).
Capability (new spec): ui-request-frame.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The common request frame, the `request` dialog kind and the Question dialog.

### In scope (approved)

- Request frame: header (kind, subject, where it was raised, asked when, blocking), ask, why now, evidence list as reference chips opening stacked dialogs, labelled agent briefing with unsupported claims marked, discussion (never answers), options with consequences, notes, submit; earlier rounds folded at the top.
- Dialog kind `request` (dialog id = the request id) with fixed related groups (Spec, Work, Code, Review, Origin, History) and a seam for one main view per request kind; request chips, the chat's Request widgets and `Waiting for you` rows open it.
- Live staleness: "Content changed" disables the answer until reload; the answer is checked on submit against the version the user saw. A draft answer survives closing the dialog.
- Question dialog: candidate answers with consequences, write my own, answer later (non-blocking).
- Remote functions (`30-platform.md` §1b): `getRequest(id)` is one `query` returning the request with its evidence list and briefing; answering is a `form.for(requestId)` with a preflight schema, `invalid(issue...)` for a stale version, that `.set`s the request and reconnects `waitingForYou`; draft answers use the shell's draft commands.
- User journeys (`user-journeys` #120): one e2e Army journey in `tests/journeys/` per spec scenario whose actor is the user (`WHEN the user …`), driven by `agent.act` and checked with `expect`; the recorded `.e2e/cache/` entries are committed in the same PR. Technical checks (live transport, request counts, validation limits) are e2e Army technical checks in `tests/e2e/` or `bun test`.

### Out of scope

- Shaping review and Define gate views (`ui-review-shaping-define`).
- Plan gate, Stuck, Amendment and Scope decision views (`ui-review-plan-build`).
- New dependency view (`ui-review-new-dependency`).
- Ship gate view (`ui-review-ship`).

### Acceptance criteria

- The recommended option is marked and never preselected.
- Only the user's click answers; content changed while open disables the answer until reload.
- A request chip in the chat opens the request dialog.
- `bun run test:journeys:replay` passes with a replayed journey for every new user scenario, and the change lists the scenario ↔ journey matrix.

### Provides to later changes

The `request` dialog kind with a main view seam per request kind, the answer form and the draft wiring; `ui-review-shaping-define`, `ui-review-plan-build`, `ui-review-new-dependency` and `ui-review-ship` add their kind's view on it.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-shell-dialogs` #49 (must be merged first)
- `requests` #23 (must be merged first)
- `ui-chat` #52 (must be merged first)
- `ui-shell-dialogs-remote-ready` #109 (must be merged first)
- `user-journeys` #120 (must be merged first)

Unblocks: `ui-review-shaping-define` #53, `ui-review-plan-build` #54, `ui-review-new-dependency` #250, `ui-review-ship` #55.

### Design references

- [10-user-and-web-ui.md › Review screens: shared rules](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#review-screens-shared-rules)
- [10-user-and-web-ui.md › 1. Required context, enforced by the application](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#1-required-context-enforced-by-the-application)
- [10-user-and-web-ui.md › 2. Common screen structure](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#2-common-screen-structure)
- [10-user-and-web-ui.md › 6. One dialog layout for every item (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#6-one-dialog-layout-for-every-item-decided)
- [10-user-and-web-ui.md › Other review screens](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#other-review-screens)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; `test-from-spec` and `e2e-army-testing` for user journeys; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-review-shaping-define` (#53)

**Change name:** `ui-review-shaping-define` · **Module:** `web-ui` · **Wave:** 12

### Start

Open a worktree for the change (`wt switch -c change/ui-review-shaping-define --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-review-shaping-define

Context: change `ui-review-shaping-define` of the livespec workbench, GitHub issue ttdua/livespec#53.
Goal: The Shaping review and the Define gate dialogs, on the common request frame.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-request-frame (#249), ui-shell-dialogs (#49), requests (#23), shaping (#22), durable-docs (#20), durable-docs-remote-ready (#98), ui-shell-dialogs-remote-ready (#109), user-journeys (#120).
Capability (new spec): ui-review-shaping-define.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The Shaping review and the Define gate dialogs, on the common request frame.

### In scope (approved)

- Shaping review: editable proposed changes (names, priority, dependencies graph), final names shown.
- Define gate: structured spec delta (New / Changed / Removed blocks, word diff, WHEN/THEN cards), inline comments per requirement or scenario, raw `spec.md` toggle.
- Both are main views of the `request` dialog kind from `ui-request-frame`; the frame (ask, evidence, briefing, options, answer form, drafts) is not rebuilt here.
- Remote functions (`30-platform.md` §1b): the Define gate delta is one query per change, never one per requirement; inline comments are `command`s with `withOverride`; answers go through the frame's answer form.
- User journeys (`user-journeys` #120): one e2e Army journey in `tests/journeys/` per spec scenario whose actor is the user (`WHEN the user …`), driven by `agent.act` and checked with `expect`; the recorded `.e2e/cache/` entries are committed in the same PR. Technical checks (live transport, request counts, validation limits) are e2e Army technical checks in `tests/e2e/` or `bun test`.

### Acceptance criteria

- Inline comments survive a revision of the delta.
- `bun run test:journeys:replay` passes with a replayed journey for every new user scenario, and the change lists the scenario ↔ journey matrix.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-request-frame` #249 (must be merged first)
- `ui-shell-dialogs` #49 (must be merged first)
- `requests` #23 (must be merged first)
- `shaping` #22 (must be merged first)
- `durable-docs` #20 (must be merged first)
- `durable-docs-remote-ready` #98 (must be merged first)
- `ui-shell-dialogs-remote-ready` #109 (must be merged first)
- `user-journeys` #120 (must be merged first)

Unblocks: nothing.

### Design references

- [10-user-and-web-ui.md › Review screen: Define gate](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#review-screen-define-gate)
- [10-user-and-web-ui.md › 2. Common screen structure](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#2-common-screen-structure)
- [10-user-and-web-ui.md › 3. Per-screen content](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#3-per-screen-content)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; `test-from-spec` and `e2e-army-testing` for user journeys; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-review-plan-build` (#54)

**Change name:** `ui-review-plan-build` · **Module:** `web-ui` · **Wave:** 12

### Start

Open a worktree for the change (`wt switch -c change/ui-review-plan-build --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-review-plan-build

Context: change `ui-review-plan-build` of the livespec workbench, GitHub issue ttdua/livespec#54.
Goal: The Plan gate, the build-time request dialogs and the unit dialog.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-request-frame (#249), ui-shell-dialogs (#49), requests (#23), units-and-evidence (#24), ui-shell-dialogs-remote-ready (#109), user-journeys (#120).
Capability (new spec): ui-review-plan-build.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The Plan gate, the build-time request dialogs and the unit dialog.

### In scope (approved)

- Plan gate: units table, dependency graph, coverage matrix with gaps, red-on-base output, editable difficulty, tags and build mode with who proposed them.
- Stuck (attempts with diffs and output), Amendment (old vs new), Scope decision (options with cost), as main views of the `request` dialog kind from `ui-request-frame`.
- Dialog kind `unit` (dialog id = the unit id): main panel with the unit's contract (files, Verify), state and attempts; related panel with its change and its requests.
- Remote functions (`30-platform.md` §1b): the Plan gate reads units, dependency graph, coverage and red-on-base output in one `query` per change; edits are part of the answer `form`, not separate commands; Stuck attempts with diffs come from one query per request; answers go through the frame's answer form.
- User journeys (`user-journeys` #120): one e2e Army journey in `tests/journeys/` per spec scenario whose actor is the user (`WHEN the user …`), driven by `agent.act` and checked with `expect`; the recorded `.e2e/cache/` entries are committed in the same PR. Technical checks (live transport, request counts, validation limits) are e2e Army technical checks in `tests/e2e/` or `bun test`.

### Out of scope

- The request frame and the Question dialog (`ui-request-frame`).
- The New dependency dialog (`ui-review-new-dependency`).

### Acceptance criteria

- Coverage gaps are highlighted.
- Edits on the Plan gate are part of the answer.
- A unit chip opens the unit dialog.
- `bun run test:journeys:replay` passes with a replayed journey for every new user scenario, and the change lists the scenario ↔ journey matrix.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-request-frame` #249 (must be merged first)
- `ui-shell-dialogs` #49 (must be merged first)
- `requests` #23 (must be merged first)
- `units-and-evidence` #24 (must be merged first)
- `ui-shell-dialogs-remote-ready` #109 (must be merged first)
- `user-journeys` #120 (must be merged first)

Unblocks: nothing.

### Design references

- [10-user-and-web-ui.md › Review screen: Plan gate](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#review-screen-plan-gate)
- [10-user-and-web-ui.md › 3. Per-screen content](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#3-per-screen-content)
- [10-user-and-web-ui.md › Other review screens](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#other-review-screens)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; `test-from-spec` and `e2e-army-testing` for user journeys; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-review-new-dependency` (#250)

**Change name:** `ui-review-new-dependency` · **Module:** `web-ui` · **Wave:** 12

### Start

Open a worktree for the change (`wt switch -c change/ui-review-new-dependency --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-review-new-dependency

Context: change `ui-review-new-dependency` of the livespec workbench, GitHub issue ttdua/livespec#250.
Goal: The New dependency dialog.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-request-frame (#249), mcp-tools-change (#40), user-journeys (#120).
Capability (new spec): ui-review-new-dependency.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The New dependency dialog.

### In scope (approved)

- New dependency: what was discovered, where (unit, file), the other change's state, the dependency graph before and after (a cycle is shown refused), the effect on start and build (`dependencyBlock`); choices add or refuse.
- A main view of the `request` dialog kind from `ui-request-frame`; opened by the main agent's `request_dependency` tool (`mcp-tools-change`).
- Remote functions (`30-platform.md` §1b): both graphs come from one `query` per request; the answer goes through the frame's answer form.
- User journeys (`user-journeys` #120): one e2e Army journey in `tests/journeys/` per spec scenario whose actor is the user (`WHEN the user …`), driven by `agent.act` and checked with `expect`; the recorded `.e2e/cache/` entries are committed in the same PR. Technical checks (live transport, request counts, validation limits) are e2e Army technical checks in `tests/e2e/` or `bun test`.

### Acceptance criteria

- The dependency graph is shown before and after the proposed dependency.
- Refusing leaves the change's dependencies unchanged.
- `bun run test:journeys:replay` passes with a replayed journey for every new user scenario, and the change lists the scenario ↔ journey matrix.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-request-frame` #249 (must be merged first)
- `mcp-tools-change` #40 (must be merged first)
- `user-journeys` #120 (must be merged first)

Unblocks: nothing.

### Design references

- [10-user-and-web-ui.md › Other review screens](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#other-review-screens)
- [10-user-and-web-ui.md › 3. Per-screen content](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#3-per-screen-content)
- [10-user-and-web-ui.md › Change dependencies](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#change-dependencies)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; `test-from-spec` and `e2e-army-testing` for user journeys; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-review-ship` (#55)

**Change name:** `ui-review-ship` · **Module:** `web-ui` · **Wave:** 12

### Start

Open a worktree for the change (`wt switch -c change/ui-review-ship --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-review-ship

Context: change `ui-review-ship` of the livespec workbench, GitHub issue ttdua/livespec#55.
Goal: The Ship gate dialog and the Merge action.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-request-frame (#249), ui-shell-dialogs (#49), requests (#23), review-findings (#25), ship-and-merge (#46), ui-shell-dialogs-remote-ready (#109), user-journeys (#120).
Capability (new spec): ui-review-ship.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The Ship gate dialog and the Merge action.

### In scope (approved)

- Review summary (fixed, disputed with the verifier's reason, rebutted, follow-ups), durable docs table, diff by file, spec diff, PR description preview; follow-ups can become issues.
- Merge button gated on CI, warning without CI, confirmation.
- Remote functions (`30-platform.md` §1b): `getShipGate(changeId)` is one `query` (review summary, durable docs table, diff by file, spec diff, PR preview); CI state comes from one `query.live` per change reading the stored checks; Merge is a `command` that refreshes the change and reconnects the board in the same request; follow-up issues are created with a `form`.
- The Ship gate is a main view of the `request` dialog kind from `ui-request-frame`; answers go through the frame's answer form.
- User journeys (`user-journeys` #120): one e2e Army journey in `tests/journeys/` per spec scenario whose actor is the user (`WHEN the user …`), driven by `agent.act` and checked with `expect`; the recorded `.e2e/cache/` entries are committed in the same PR. Technical checks (live transport, request counts, validation limits) are e2e Army technical checks in `tests/e2e/` or `bun test`.

### Acceptance criteria

- Merge is disabled while a required check is not green.
- Merge asks for confirmation.
- `bun run test:journeys:replay` passes with a replayed journey for every new user scenario, and the change lists the scenario ↔ journey matrix.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-request-frame` #249 (must be merged first)
- `ui-shell-dialogs` #49 (must be merged first)
- `requests` #23 (must be merged first)
- `review-findings` #25 (must be merged first)
- `ship-and-merge` #46 (must be merged first)
- `ui-shell-dialogs-remote-ready` #109 (must be merged first)
- `user-journeys` #120 (must be merged first)

Unblocks: nothing.

### Design references

- [10-user-and-web-ui.md › Review screen: Ship gate and merge](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#review-screen-ship-gate-and-merge)
- [01-workflow.md › Ship, PR and merge](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#ship-pr-and-merge)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; `test-from-spec` and `e2e-army-testing` for user journeys; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-timelines` (#56)

**Change name:** `ui-timelines` · **Module:** `web-ui` · **Wave:** 10

### Start

Open a worktree for the change (`wt switch -c change/ui-timelines --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-timelines

Context: change `ui-timelines` of the livespec workbench, GitHub issue ttdua/livespec#56.
Goal: Change and Shaping dialogs with their timelines and live sessions.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-shell-dialogs (#49), change-lifecycle (#21), session-pool (#42), inputs-remote-ready (#96), ui-shell-dialogs-remote-ready (#109), user-journeys (#120), shaping (#22), units-and-evidence (#24), ui-usage (#59).
Capability (new spec): ui-timelines.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Change and Shaping dialogs with their timelines and live sessions.

### In scope (approved)

- Timeline of steps: repeated phases with iteration and reason, unit steps nested, expected remaining steps muted; every row expands to brief, report and documents.
- Live session activity (messages, tool calls, diffs) for the main session and subagents.
- Pause, Interrupt, stop a subagent, open a new session; mount `ui-usage`'s Cost group component in the change dialog's related panel.
- Remote functions (`30-platform.md` §1b): `getTimeline(ref)` is one `query` with every step and nested unit step; an expanded row loads its brief, report and documents through the shell's `getItem`; live activity uses the dialog stack's one `query.live` (no live query of its own) with a paged `query` for its rows; Inputs per session come from `InputQueue.list` (`inputs-remote-ready`); Pause, Interrupt and stop are `command`s that `.set` the timeline and reconnect the dialog stack's stream; the Cost group uses `ui-usage`'s batched per-change cost.
- User journeys (`user-journeys` #120): one e2e Army journey in `tests/journeys/` per spec scenario whose actor is the user (`WHEN the user …`), driven by `agent.act` and checked with `expect`; the recorded `.e2e/cache/` entries are committed in the same PR. Technical checks (live transport, request counts, validation limits) are e2e Army technical checks in `tests/e2e/` or `bun test`.

### Acceptance criteria

- A loop shows as new rows, never overwriting history.
- Interrupt stops the current turn at once.
- `bun run test:journeys:replay` passes with a replayed journey for every new user scenario, and the change lists the scenario ↔ journey matrix.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-shell-dialogs` #49 (must be merged first)
- `change-lifecycle` #21 (must be merged first)
- `session-pool` #42 (must be merged first)
- `inputs-remote-ready` #96 (must be merged first)
- `ui-shell-dialogs-remote-ready` #109 (must be merged first)
- `user-journeys` #120 (must be merged first)
- `shaping` #22 (must be merged first): the Shaping dialog and its timeline
- `units-and-evidence` #24 (must be merged first): unit steps nested under build rows
- `ui-usage` #59 (must be merged first): the batched per-change cost of the Cost group

Unblocks: nothing.

### Design references

- [10-user-and-web-ui.md › Change page: the timeline](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#change-page-the-timeline)
- [10-user-and-web-ui.md › Watching workers](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#watching-workers)
- [20-agents.md › Interrupt](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#interrupt)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; `test-from-spec` and `e2e-army-testing` for user journeys; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-specs-view` (#57)

**Change name:** `ui-specs-view` · **Module:** `web-ui` · **Wave:** 8

### Start

Open a worktree for the change (`wt switch -c change/ui-specs-view --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-specs-view

Context: change `ui-specs-view` of the livespec workbench, GitHub issue ttdua/livespec#57.
Goal: The Specs view of the durable docs.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-shell-dialogs (#49), durable-docs (#20), durable-docs-remote-ready (#98), ui-shell-dialogs-remote-ready (#109).
Capability (new spec): ui-specs-view.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The Specs view of the durable docs.

### In scope (approved)

- Capabilities with requirements and scenarios, owned paths and change history; product, constraints, glossary (searchable), decisions with status.
- "Being changed by <change>" badges.
- Remote functions (`30-platform.md` §1b): `getSpecs(projectId)` is one `query` built from `living`, `locks` and `openDeltas` (`durable-docs-remote-ready`), so the "being changed by" badges need no per-item or per-change call; one `query.live` per project yields the docs version; an item's history loads on demand in its dialog.
- Live: one `query.live` per project on `doc.delta-changed`, `doc.locks-changed` and `doc.version-created` (`durable-docs-remote-ready`).

### Acceptance criteria

- Every item opens its own dialog.
- Badges reflect the current locks and deltas.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-shell-dialogs` #49 (must be merged first)
- `durable-docs` #20 (must be merged first)
- `durable-docs-remote-ready` #98 (must be merged first)
- `ui-shell-dialogs-remote-ready` #109 (must be merged first)

Unblocks: nothing.

### Design references

- [10-user-and-web-ui.md › Durable docs (project knowledge)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#durable-docs-project-knowledge)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-settings-pools` (#58)

**Change name:** `ui-settings-pools` · **Module:** `web-ui` · **Wave:** 8

### Start

Open a worktree for the change (`wt switch -c change/ui-settings-pools --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-settings-pools

Context: change `ui-settings-pools` of the livespec workbench, GitHub issue ttdua/livespec#58.
Goal: Settings for pools, models and deciders.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-shell-dialogs (#49), decider-system-one (#36), model-pools-remote-ready (#108), ui-shell-dialogs-remote-ready (#109).
Capability (new spec): ui-settings-pools.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Settings for pools, models and deciders.

### In scope (approved)

- Orchestrator pool; worker pool (agents, discovered models, tier, scores and traits editable, concurrency).
- Decider list and strategy; per-project mode and frontier switch.
- Agent prerequisites: check that `pi` (>= 1.0.4) and `pi-acp` are installed, with the install command when one is missing or too old (moved here from the first-run environment check).
- Remote functions (`30-platform.md` §1b): `getPools()` is one `query` returning both pools with every model, tier, scores, traits and offered efforts (computed with `offeredEfforts` from the listed models, never one call per model); score, tier and concurrency edits are `form.for(modelId)` with preflight schemas that `.set` the pools query; the agent start check is a `command`; the decider list and strategy are one `query` and one `form`.
- Live: one `query.live` on the app event `pools.changed` (`model-pools-remote-ready`) refreshes the pools query when the decider rescores a model.

### Acceptance criteria

- A user edit of a model score overrides the decider's score.
- Invalid concurrency values are refused.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-shell-dialogs` #49 (must be merged first)
- `decider-system-one` #36 (must be merged first)
- `model-pools-remote-ready` #108 (must be merged first)
- `ui-shell-dialogs-remote-ready` #109 (must be merged first)

Unblocks: nothing.

### Design references

- [01-workflow.md › Pools and deciders](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#pools-and-deciders)
- [20-agents.md › Decider list (decided, global)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#decider-list-decided-global)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-usage` (#59)

**Change name:** `ui-usage` · **Module:** `web-ui` · **Wave:** 8

### Start

Open a worktree for the change (`wt switch -c change/ui-usage --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-usage

Context: change `ui-usage` of the livespec workbench, GitHub issue ttdua/livespec#59.
Goal: The usage page and the cost in the change dialog.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-shell-dialogs (#49), usage-metrics (#45), usage-remote-ready (#100), ui-shell-dialogs-remote-ready (#109), user-journeys (#120).
Capability (new spec): ui-usage.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

The usage page and the cost in the change dialog.

### In scope (approved)

- Cost, Tokens and Breakdown views; 24h / 7d / 30d / 90d; stacked daily chart; filters; prices with overrides and aliases; workflow metrics.
- The Cost group component for a change (total so far, per phase and per unit, cache hit rate) with its remote reads, exported for the change dialog and shown on the dev fixture dialog; mounting it in the change dialog belongs to `ui-timelines` #56, which owns the `change` dialog kind.
- Per-change cost for many items at once (board cards, lists) through one `query.batch` remote function: group the batched change ids by project and call `UsageReports.costs({ projectId, groupBy: "change" })` once per project, then look each change up; no per-change server call.
- Remote functions (`30-platform.md` §1b): the Usage page reads `costs` and `workflow` once per view and window (`query` with an object argument); price overrides, aliases and the retention setting are `form`s that refresh the page queries in the same request, with `invalid(issue...)` for refused values.
- Builds the request-count test helper (render a list with 1 and 20 rows, count remote requests and service calls) and the mapping from domain errors to `error()` / `invalid(issue...)` that later `ui-*` changes reuse; usage settings forms use the field issues of `usage-remote-ready`.
- User journeys (`user-journeys` #120): one e2e Army journey in `tests/journeys/` per spec scenario whose actor is the user (`WHEN the user …`), driven by `agent.act` and checked with `expect`; the recorded `.e2e/cache/` entries are committed in the same PR. Technical checks (live transport, request counts, validation limits) are e2e Army technical checks in `tests/e2e/` or `bun test`.

### Out of scope

- The `change` dialog kind and mounting the Cost group in it: `ui-timelines` #56.

### Acceptance criteria

- Totals equal the sum of the chart.
- Unpriced models are labelled.
- `bun run test:journeys:replay` passes with a replayed journey for every new user scenario, and the change lists the scenario ↔ journey matrix.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-shell-dialogs` #49 (must be merged first)
- `usage-metrics` #45 (must be merged first)
- `usage-remote-ready` #100 (must be merged first)
- `ui-shell-dialogs-remote-ready` #109 (must be merged first)
- `user-journeys` #120 (must be merged first)

Unblocks: `ui-timelines` #56 (mounts the Cost group in the change dialog).

### Design references

- [10-user-and-web-ui.md › Usage and metrics (proposal, modelled on t3code's Usage page)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#usage-and-metrics-proposal-modelled-on-t3codes-usage-page)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; `test-from-spec` and `e2e-army-testing` for user journeys; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `notifications` (#60)

**Change name:** `notifications` · **Module:** `web-ui` · **Wave:** 9

### Start

Open a worktree for the change (`wt switch -c change/notifications --no-cd`), start pi in it, then send:

```text
/opsx-ff notifications

Context: change `notifications` of the livespec workbench, GitHub issue ttdua/livespec#60.
Goal: Tell the user when an answer is needed.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: requests (#23), app-daemon (#16).
Capability (new spec): notifications.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Tell the user when an answer is needed.

### In scope (approved)

- Desktop notifications (`osascript`, `notify-send`) only for requests waiting for the user and blocking system problems; tab badge; browser notifications while a tab is open.
- A notification carries the ask and the why-now line; clicking opens the request dialog's deep link.
- Remote functions (`30-platform.md` §1b): the tab badge reuses the shell's `waitingForYou` `query.live`; browser notifications come from one `query.live` per project yielding newly waiting requests (id, ask, why-now), so the client never polls or fetches per request; desktop notifications run on the server from domain events.

### Acceptance criteria

- Finished work and passing CI never notify.
- Clicking a notification opens the right dialog.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `requests` #23 (must be merged first)
- `app-daemon` #16 (must be merged first)

Unblocks: nothing.

### Design references

- [10-user-and-web-ui.md › Notifications](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#notifications)
- [10-user-and-web-ui.md › 4. Notifications and chat carry the ask](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#4-notifications-and-chat-carry-the-ask)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `workflow-packs` (#61)

**Change name:** `workflow-packs` · **Module:** `platform` · **Wave:** 6

### Start

Open a worktree for the change (`wt switch -c change/workflow-packs --no-cd`), start pi in it, then send:

```text
/opsx-ff workflow-packs

Context: change `workflow-packs` of the livespec workbench, GitHub issue ttdua/livespec#61.
Goal: Workflow packs on top of the livespec core, with `agent-skills` as the bundled default.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: sqlite-store (#17), domain-contracts (#18), composition-root (#72), project-settings (#19).
Capability (new spec): workflow-packs.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Workflow packs on top of the livespec core, with `agent-skills` as the bundled default.

### In scope (approved)

- Manifest: phases with phase kinds (`specify`, `plan`, `build`, `review`, `ship`), gates (`human`, `self`, `escalating`), checks from the core check catalog, loops and limits, skills per role and phase, subagent policy, prompt fragments.
- The core check catalog: check names and the phase kinds each is allowed in.
- Loader and validator; immutable pack versions with a skills snapshot.
- Bundled `agent-skills` pack (addyosmani/agent-skills, pinned commit) as the default.
- Resolve the project's `workflowPack` setting to the pack's current version, for the pin taken at Start and at Shaping open.
- Pack switch guard in the project settings change: refused while a holder exists, the holders named from a holder-source port (in-memory fake until `change-lifecycle` and `shaping` provide theirs).
- List reads for the UI (`30-platform.md` §1b): packs with their versions and holders in one call.

### Out of scope

- Other packs (superpowers, mattpocock-skills): later, same contract.
- Storing the pin on the change (`change-lifecycle`) and on the Shaping (`shaping`).
- Running the checks (each owning change).

### Acceptance criteria

- An invalid manifest is refused with field paths.
- A check outside the catalog, or in a phase kind it is not allowed in, is refused.
- The bundled pack loads and validates.
- The project's current pack version is resolved for a pin.
- A pack switch is refused while a holder exists, naming it.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `sqlite-store` #17 (must be merged first)
- `domain-contracts` #18 (must be merged first)
- `composition-root` #72 (must be merged first)
- `project-settings` #19 (must be merged first)

Unblocks: `change-lifecycle` #21, `role-prompts` #41, `ui-settings-library` #64.

### Design references

- [30-platform.md › 4. Workflow packs](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#4-workflow-packs)
- [30-platform.md › What a pack defines](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#what-a-pack-defines)
- [30-platform.md › Core check catalog (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#core-check-catalog-decided)
- [30-platform.md › Which pack a change uses (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#which-pack-a-change-uses-decided)
- [30-platform.md › Tables](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#tables)

Other references:

- pi-livespec `src/packs/agent-skills.yaml` as the starting point.

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `skill-library` (#62)

**Change name:** `skill-library` · **Module:** `platform` · **Wave:** 5

### Start

Open a worktree for the change (`wt switch -c change/skill-library --no-cd`), start pi in it, then send:

```text
/opsx-ff skill-library

Context: change `skill-library` of the livespec workbench, GitHub issue ttdua/livespec#62.
Goal: livespec ships skills and delivers them to every agent runtime without manual installation.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: sqlite-store (#17), domain-contracts (#18), composition-root (#72).
Capability (new spec): skill-library.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

livespec ships skills and delivers them to every agent runtime without manual installation.

### In scope (approved)

- App-level library: import from a git repository and ref, a URL or a folder; immutable versions; update from source.
- Shared skills are on in every project by default; a project disables one or limits it to roles or phases.
- Per-session skill set (pack skills for the role and phase + project shared skills), materialised read-only in the app data dir.
- Delivery per agent: `flag` (pi `--skill`), `project-dir` (links in the worktree, excluded from git), `inline` (text in the task).
- Collision warning with the agent's own skills; delivery recorded per session.
- List reads for the UI (`30-platform.md` §1b): skills with versions and per-project state in one call.

### Acceptance criteria

- A pi session receives the skills through `--skill`.
- A running session keeps its skill versions after an update.
- A disabled skill is not delivered in that project.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `sqlite-store` #17 (must be merged first)
- `domain-contracts` #18 (must be merged first)
- `composition-root` #72 (must be merged first)

Unblocks: `session-pool` #42, `ui-settings-library` #64.

### Design references

- [30-platform.md › 5. Skills shipped by livespec](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#5-skills-shipped-by-livespec)
- [30-platform.md › Library](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#library)
- [30-platform.md › Delivery without manual installation](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#delivery-without-manual-installation)

Other references:

- Multica skills: https://multica.ai/docs/skills

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `mcp-library` (#63)

**Change name:** `mcp-library` · **Module:** `platform` · **Wave:** 6

### Start

Open a worktree for the change (`wt switch -c change/mcp-library --no-cd`), start pi in it, then send:

```text
/opsx-ff mcp-library

Context: change `mcp-library` of the livespec workbench, GitHub issue ttdua/livespec#63.
Goal: An app-level MCP server library with per-project opt-in.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: project-settings (#19).
Capability (new spec): mcp-library.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

An app-level MCP server library with per-project opt-in.

### In scope (approved)

- Servers: name, stdio command or URL, environment variable names; values read from the user's environment or the OS keychain (`Bun.secrets`) at session start, never stored.
- Per project: opt in, and limit to roles and phases.
- Start check and tool listing.
- Runtime-owned tools and MCP servers listed per agent, with a deny list per project or role; servers with forge or git names flagged.
- List reads for the UI (`30-platform.md` §1b): servers with per-project opt-ins, roles and phases in one call.

### Acceptance criteria

- A secret value never reaches the database.
- A server not opted in is not passed to the session.
- A denied runtime tool is excluded from the allowlist.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `project-settings` #19 (must be merged first)

Unblocks: `session-pool` #42, `ui-settings-library` #64.

### Design references

- [30-platform.md › 2b. Tools and MCP servers the runtime brings (proposal)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#2b-tools-and-mcp-servers-the-runtime-brings-proposal)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-settings-library` (#64)

**Change name:** `ui-settings-library` · **Module:** `web-ui` · **Wave:** 8

### Start

Open a worktree for the change (`wt switch -c change/ui-settings-library --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-settings-library

Context: change `ui-settings-library` of the livespec workbench, GitHub issue ttdua/livespec#64.
Goal: Settings for workflow packs, skills and MCP servers.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-shell-dialogs (#49), workflow-packs (#61), skill-library (#62), mcp-library (#63), app-config (#71), app-config-settings-view (#104), project-settings-remote-ready (#106), ui-shell-dialogs-remote-ready (#109).
Capability (new spec): ui-settings-library.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Settings for workflow packs, skills and MCP servers.

### In scope (approved)

- Workflow pack per project, disabled while changes or Shapings are in progress, holders listed.
- Project maintenance section in the project settings with "Init specs" (the action itself comes from `spec-init`); "Delete project" joins it in its own change.
- Skill library: import, update, versions, per-project disable.
- MCP library: add, check, per-project opt-in with roles and phases, runtime deny list.
- App settings page for `config.toml`: telemetry (DSN as a secret field, environment, traces sample rate, logs on/off) and log level, validated, with a "restart to apply" notice after save.
- Remote functions (`30-platform.md` §1b): one `query` per settings page (packs with holders, skills with versions and per-project state, MCP servers with roles and phases) returns every row; each edit is a `form.for(id)` that `.set`s the page query; the config page is a `form` whose DSN field is named `_dsn` (never echoed back), with field issues through `invalid` and the restart notice from the result.
- Reads the config through `readSettingsView()` (`app-config-settings-view`): secrets only as set or not set, read-only values marked with their source; app settings follow `app.settings-changed` (`project-settings-remote-ready`).

### Acceptance criteria

- The pack switch shows why it is disabled.
- A skill update creates a new version.
- An invalid sample rate is refused with its field path; a saved DSN is never shown in full again.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-shell-dialogs` #49 (must be merged first)
- `workflow-packs` #61 (must be merged first)
- `skill-library` #62 (must be merged first)
- `mcp-library` #63 (must be merged first)
- `app-config` #71 (must be merged first)
- `app-config-settings-view` #104 (must be merged first)
- `project-settings-remote-ready` #106 (must be merged first)
- `ui-shell-dialogs-remote-ready` #109 (must be merged first)

Unblocks: nothing.

### Design references

- [30-platform.md › 6. Config, composition and observability](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)
- [30-platform.md › 4. Workflow packs](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#4-workflow-packs)
- [30-platform.md › 5. Skills shipped by livespec](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#5-skills-shipped-by-livespec)
- [30-platform.md › 2b. Tools and MCP servers the runtime brings (proposal)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#2b-tools-and-mcp-servers-the-runtime-brings-proposal)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `project-delete` (#169)

**Change name:** `project-delete` · **Module:** `web-ui` · **Wave:** 9

### Start

Open a worktree for the change (`wt switch -c change/project-delete --no-cd`), start pi in it, then send:

```text
/opsx-ff project-delete

Context: change `project-delete` of the livespec workbench, GitHub issue ttdua/livespec#169.
Goal: Delete a project from the project settings.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there.
Merged dependencies to build on: project-settings (#19), repo-workspace (#28), change-lifecycle (#21), ui-settings-library (#64), ui-connections-projects (#50), user-journeys (#120).
Capability (new spec): project-delete.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Delete a project from the project settings.

### In scope (approved)

- "Delete project" in the project maintenance section of the project settings (`ui-settings-library`), next to "Init specs", with a confirmation that names the repository.
- Removes the project, its settings and history through `ProjectService.remove` (added by `ui-connections-projects`) and publishes the change so the project list updates.
- Remote functions (`30-platform.md` §1b): delete is a `form` that refreshes `getProjects()` in the same request and redirects to the project list.
- User journeys (`user-journeys` #120): one e2e Army journey in `tests/journeys/` per spec scenario whose actor is the user (`WHEN the user …`), driven by `agent.act` and checked with `expect`; the recorded `.e2e/cache/` entries are committed in the same PR. Technical checks (live transport, request counts, validation limits) are e2e Army technical checks in `tests/e2e/` or `bun test`.

### Acceptance criteria

- A deleted project disappears from the project list.
- `bun run test:journeys:replay` passes with a replayed journey for every new user scenario, and the change lists the scenario ↔ journey matrix.

### Open questions for the brainstorm

- The clone folder and change worktrees on disk: remove them, keep them, or ask.
- Changes, Shapings and sessions in progress: refuse the delete (listing the holders), or stop them first.
- Data owned by the project in other modules (changes, requests, durable docs, usage): delete, or keep for usage reports.

### Dependencies

- `project-settings` #19 (must be merged first)
- `repo-workspace` #28 (must be merged first)
- `change-lifecycle` #21 (must be merged first)
- `ui-settings-library` #64 (must be merged first)
- `ui-connections-projects` #50 (must be merged first)
- `user-journeys` #120 (must be merged first)

Unblocks: nothing.

### Design references

- [10-user-and-web-ui.md › Opening the app](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#opening-the-app)
- [10-user-and-web-ui.md › Project settings (so far)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#project-settings-so-far)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; `test-from-spec` and `e2e-army-testing` for user journeys; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `web-remote-platform` (#103)

**Change name:** `web-remote-platform` · **Module:** `remote-functions` · **Wave:** 6

### Follow-up of

Revisits `app-daemon` #16 (PR #70), `observability` #73 (PR #82), `repo-scaffold` #2 (PR #65). These changes shipped before the remote functions rules (`30-platform.md` §1b, PR #102). The UI screens that build on them need these gaps closed first; the original issues stay closed.

Gaps (evidence on `main`):

- `apps/web/src/main.ts:17` serves the binary with `Bun.serve({ hostname, port, fetch })` and no `idleTimeout`; Bun closes a response idle for 10 s. Reproduced with Bun 1.4: an event stream quiet for 13 s is reset at 12 s (ECONNRESET, "Bun.serve() timed out a request after 10 seconds").
- Only `packages/adapter-bun/src/handler.js:74` (`bun_server.timeout(request, 0)` for `text/event-stream`) keeps live streams open, and no test covers it through the binary.
- `packages/telemetry/src/web.ts:33` names every span `${method} ${target}`, so every remote call is `POST /_app/remote/<hash>` in traces; a live stream's span ends when the response is returned, not when the stream ends.
- `apps/web/src/lib/server/composition/request.ts:70` drops `kind: "validation"` errors without a log.
- Nothing checks remote files: Kit serves a `.remote.ts` only when the server module graph imports it (see the workaround import in `hooks.server.ts`), so an unimported remote file fails silently.

Impact: Every live screen (board, timelines, chat, badges) can drop and reconnect in a loop, and remote calls cannot be told apart in traces.

### Start

Open a worktree for the change (`wt switch -c change/web-remote-platform --no-cd`), start pi in it, then send:

```text
/opsx-ff web-remote-platform

Context: change `web-remote-platform` of the livespec workbench, GitHub issue ttdua/livespec#103.
Goal: Make the web server safe and observable for remote functions and live streams.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-shell-dialogs (#49), observability (#73).
Capabilities (modified specs): app-daemon, observability, repo-scaffold; no new capability.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Make the web server safe and observable for remote functions and live streams.

### In scope (approved)

- Today the binary's `Bun.serve` (`apps/web/src/main.ts`) sets no `idleTimeout`, so an idle response is cut after Bun's default 10 s; reproduced: an event stream quiet for 13 s is reset at 12 s. The adapter handler's `server.timeout(request, 0)` for `text/event-stream` saves it, but nothing tests that path.
- Live streams: `idleTimeout` set on the daemon's server, a heartbeat comment on event streams every 15 s, and an end-to-end test through the compiled binary that a stream idle for 20 s stays open and that closing it aborts `request.signal`.
- Guard tests: a remote `POST` and a live `GET` are refused with a foreign `Origin` and with a foreign `Host`, and accepted on loopback; no cookie is involved.
- Tracing: each remote call is a span `remote:<file>/<name>` (today one span per HTTP request named by the opaque `/_app/remote/<hash>` path); a live stream has a span that ends when the stream ends; validation failures are logged at `debug` without values.
- Repository test for remote files: a `*.remote.ts` lives under `src/lib/features/<feature>/remote/` (or `src/routes/` for the existing dev files), exports only remote functions, and is imported by a page, a hook or `hooks.server.ts`.

### Out of scope

- Any change to `ui-shell-dialogs` code before it is merged; this change starts after it.

### Acceptance criteria

- A live stream quiet for 20 s through the compiled binary stays open.
- Closing a live stream stops its server generator.
- A remote call shows up in traces under its function name.
- A remote file that no page or hook imports fails the repository test.

### Provides to later changes

The transport and tracing every `ui-*` live screen relies on.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-shell-dialogs` #49 (must be merged first)
- `observability` #73 (must be merged first)

Unblocks: `ui-shell-dialogs-remote-ready` #109.

### Design references

- [30-platform.md › 1b. Remote functions (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1b-remote-functions-decided)
- [30-platform.md › Observability (Sentry protocol, Rustrak)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#observability-sentry-protocol-rustrak)
- [30-platform.md › 1. Tech stack](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1-tech-stack)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `app-config-settings-view` (#104)

**Change name:** `app-config-settings-view` · **Module:** `remote-functions` · **Wave:** 4

### Follow-up of

Revisits `app-config` #71 (PR #75). These changes shipped before the remote functions rules (`30-platform.md` §1b, PR #102). The UI screens that build on them need these gaps closed first; the original issues stay closed.

Gaps (evidence on `main`):

- `packages/config/src/app-config.ts:10` holds `telemetry.dsn` in clear and the config store reads it as is; there is no read that hides it, so a settings page would send the DSN to the browser.
- Write issues carry `path` (`packages/config/src/errors.ts:3`) with no documented field mapping, and an invalid TOML file gives `path: ""`.
- No read says where a value comes from (file, env, argv, default), so the page cannot show which values it may change.

Impact: `ui-settings-library`'s app settings page cannot be built safely.

### Start

Open a worktree for the change (`wt switch -c change/app-config-settings-view --no-cd`), start pi in it, then send:

```text
/opsx-ff app-config-settings-view

Context: change `app-config-settings-view` of the livespec workbench, GitHub issue ttdua/livespec#104.
Goal: A settings view of the app config that is safe to send to the browser.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: app-config (#71).
Capabilities (modified specs): app-config; no new capability.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

A settings view of the app config that is safe to send to the browser.

### In scope (approved)

- Today the config store reads `ConfigFileValues` with `telemetry.dsn` in clear, so a settings page that returned it would send the DSN to the browser (`30-platform.md` §1b).
- `readSettingsView()`: every editable setting with its value, its source (`file`, `env`, `argv`, `default`) and whether the UI may change it (a value set by env or argv is read-only); secrets reported as `{ set: boolean }`, never their value.
- Write issues carry a field name from a documented mapping (`telemetry.dsn` → `_dsn`, …); a TOML parse failure is a form-level issue, not `path: ""`.
- Writing a secret: an empty value keeps the stored one; an explicit clear removes it.

### Out of scope

- The settings page (`ui-settings-library`).

### Acceptance criteria

- No value of `readSettingsView()` contains the DSN.
- A value set through env is reported as read-only with source `env`.
- Every write issue maps to a field name or to the form.

### Provides to later changes

The read and write API of the app settings page.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `app-config` #71 (must be merged first)

Unblocks: `ui-settings-library` #64.

### Design references

- [30-platform.md › 1b. Remote functions (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1b-remote-functions-decided)
- [30-platform.md › Bootstrap config (`AppConfig`)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#bootstrap-config-appconfig)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `app-events` (#105)

**Change name:** `app-events` · **Module:** `remote-functions` · **Wave:** 2

### Follow-up of

Revisits `domain-contracts` #18 (PR #69), `sqlite-store` #17 (PR #68). These changes shipped before the remote functions rules (`30-platform.md` §1b, PR #102). The UI screens that build on them need these gaps closed first; the original issues stay closed.

Gaps (evidence on `main`):

- Every domain event carries a project: `packages/contracts/src/events/catalog.ts:77` (`readonly projectId: ProjectId`), so app-level data has no event at all.
- App-level changes that a screen shows (pool edits, forge connections, app settings, usage prices) therefore cannot reach a `query.live`.

Impact: `ui-settings-pools`, `ui-connections-projects`, `ui-settings-library` and `ui-usage` cannot update live; they would have to poll.

### Start

Open a worktree for the change (`wt switch -c change/app-events --no-cd`), start pi in it, then send:

```text
/opsx-ff app-events

Context: change `app-events` of the livespec workbench, GitHub issue ttdua/livespec#105.
Goal: Domain events for app-level data.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: domain-contracts (#18), sqlite-store (#17).
Capabilities (modified specs): domain-contracts, sqlite-store; no new capability.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Domain events for app-level data.

### In scope (approved)

- Today every domain event carries a `projectId`, so changes to app-level data (pools, forge connections, app settings, skill and MCP libraries) have no event a `query.live` can wait on (`30-platform.md` §1b).
- App events: the same envelope without `projectId` (`id`, `type`, `occurredAt`, `payload`), a separate closed catalog `APP_EVENT_TYPES` with `app.settings-changed { version, changed }`, `pools.changed { scope: "orchestrator" | "worker", agentId?, modelId? }` and `forge.connection-changed { connectionKey }`.
- `EventBus` delivers app events with the same ordering and failure rules; subscribers filter by type; the fake records them.
- The store's transaction helper records app events and publishes them after commit, like project events.

### Out of scope

- Emitting the new events (the `*-remote-ready` changes do).

### Acceptance criteria

- An app event published after commit reaches a subscriber of its type, and a rolled-back unit publishes nothing.
- Project events and app events cannot be mixed up by type (typecheck).
- The EventBus contract suite covers app events for the fake and the system bus.

### Provides to later changes

App events that `project-settings-remote-ready`, `model-pools-remote-ready` and `forge-accounts-remote-ready` emit.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `domain-contracts` #18 (must be merged first)
- `sqlite-store` #17 (must be merged first)

Unblocks: `project-settings-remote-ready` #106, `forge-accounts-remote-ready` #99, `model-pools-remote-ready` #108, `usage-remote-ready` #100.

### Design references

- [30-platform.md › 1b. Remote functions (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1b-remote-functions-decided)
- [30-platform.md › Composition root and DI container](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#composition-root-and-di-container)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `inputs-remote-ready` (#96)

**Change name:** `inputs-remote-ready` · **Module:** `remote-functions` · **Wave:** 6

### Follow-up of

Revisits `inputs` #26 (PR #87). These changes shipped before the remote functions rules (`30-platform.md` §1b, PR #102). The UI screens that build on them need these gaps closed first; the original issues stay closed.

Gaps (evidence on `main`):

- `packages/inputs/src/server/input-queue.ts:17` and `routing-log.ts:15` read one Input or one message per call; there is no list read on the services (the repository has `listBySession`).
- Only `input.queued` is published (`packages/inputs/src/server/enqueue.ts:27`); delivery, read, acknowledgement, transfer and routing publish nothing.

Impact: `ui-chat` and `ui-timelines` would call once per row and could not follow delivery and routing live.

### Start

Open a worktree for the change (`wt switch -c change/inputs-remote-ready --no-cd`), start pi in it, then send:

```text
/opsx-ff inputs-remote-ready

Context: change `inputs-remote-ready` of the livespec workbench, GitHub issue ttdua/livespec#96.
Goal: List reads and live signals for Inputs and routing records.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: inputs (#26).
Capabilities (modified specs): inputs, domain-contracts; no new capability.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

List reads and live signals for Inputs and routing records.

### In scope (approved)

- Today `InputQueue` reads one Input (`get`, `history`) and `RoutingLog` one message (`get`), so a chat transcript or a session timeline would call once per row; and only `input.queued` is published, so delivery, read, acknowledgement, transfer and routing are invisible to a live screen (`30-platform.md` §1b).
- `InputQueue.list({ sessionId } | { projectId }, { states? })`: Inputs in queue order with their state, one store query (reuses `InputRepository.listBySession`, adds a by-project query).
- `RoutingLog.list(projectId, messageIds)`: each message's record with redirects and current routing, in input order, `undefined` for a message without a record; at most two store queries.
- Events after commit: `input.state-changed { inputId, sessionId, state }` for delivered, read, acknowledged and transferred, and `message.routed { messageId, decision, changeId? }` for records and redirects; added to the catalog.
- Spans `inputs.list` and `routing.list`; existing methods unchanged.

### Out of scope

- The chat and timeline screens (`ui-chat`, `ui-timelines`).
- Paging (callers page by message id).

### Acceptance criteria

- `list` of 20 Inputs of one session runs one store query, in queue order.
- `RoutingLog.list` of 20 messages runs at most two store queries and each entry equals `get`.
- Every state transition and every routing record or redirect publishes exactly one event after commit.

### Provides to later changes

The list reads and live signals `ui-chat` and `ui-timelines` use.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `inputs` #26 (must be merged first)

Unblocks: `ui-chat` #52, `ui-timelines` #56.

### Design references

- [30-platform.md › 1b. Remote functions (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1b-remote-functions-decided)
- [01-workflow.md › 9. Messages and Inputs](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#9-messages-and-inputs)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `references-remote-ready` (#97)

**Change name:** `references-remote-ready` · **Module:** `remote-functions` · **Wave:** 6

### Follow-up of

Revisits `references-search` #27 (PR #86). These changes shipped before the remote functions rules (`30-platform.md` §1b, PR #102). The UI screens that build on them need these gaps closed first; the original issues stay closed.

Gaps (evidence on `main`):

- `packages/references/src/server/reference-search.ts:17` `resolve` reads one reference; `packages/references/src/server/resolve.ts:41` loops over the chips of a text with one query per chip.

Impact: `ui-chat` would run one query per chip and widget.

### Start

Open a worktree for the change (`wt switch -c change/references-remote-ready --no-cd`), start pi in it, then send:

```text
/opsx-ff references-remote-ready

Context: change `references-remote-ready` of the livespec workbench, GitHub issue ttdua/livespec#97.
Goal: Resolve many references at once.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: references-search (#27).
Capabilities (modified specs): references-search; no new capability.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Resolve many references at once.

### In scope (approved)

- Today `ReferenceSearch.resolve` reads one reference and `resolveText` loops over the chips of one text with one query per chip (`resolveChips` in `server/resolve.ts`), so a chat transcript or a board of chips costs one query per chip (`30-platform.md` §1b).
- `resolveMany(projectId, refs)`: one `references` query per reference kind present (`kind = ? and id in (…)`), results in input order with the same `Resolution` (`current`, `changed`, `missing`) as `resolve`.
- `resolveTexts(projectId, texts)`: the chips of every text resolved through one `resolveMany` call; `resolveText` becomes `resolveTexts` with one text.
- Span `references.resolve-many` with the reference count.

### Out of scope

- Chat widgets and chips (`ui-chat`).
- Changes to the reference format or the index (it already follows domain events).

### Acceptance criteria

- Resolving 50 references of 3 kinds runs at most 3 item queries.
- Each result equals `resolve` for the same reference, including `changed` and `missing`.
- `resolveText` keeps its behaviour and runs one query per kind instead of one per chip.

### Provides to later changes

`resolveMany` and `resolveTexts` for the `query.batch` remote functions of `ui-chat`.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `references-search` #27 (must be merged first)

Unblocks: `ui-chat` #52.

### Design references

- [30-platform.md › 1b. Remote functions (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1b-remote-functions-decided)
- [20-agents.md › References and search](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/20-agents.md#references-and-search)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `durable-docs-remote-ready` (#98)

**Change name:** `durable-docs-remote-ready` · **Module:** `remote-functions` · **Wave:** 6

### Follow-up of

Revisits `durable-docs` #20 (PR #85). These changes shipped before the remote functions rules (`30-platform.md` §1b, PR #102). The UI screens that build on them need these gaps closed first; the original issues stay closed.

Gaps (evidence on `main`):

- `packages/durable-docs/src/services/durable-docs.ts:42` `delta(c)` reads one change, so "being changed by" badges need one call per open change.
- `writeDelta` (`durable-docs.ts:99`), `discard` and lock changes publish nothing; `applyOnMerge` returns its `doc.version-created` events to the caller instead of publishing them.

Impact: `ui-specs-view` and the Define gate would call per change and could not follow delta edits live.

### Start

Open a worktree for the change (`wt switch -c change/durable-docs-remote-ready --no-cd`), start pi in it, then send:

```text
/opsx-ff durable-docs-remote-ready

Context: change `durable-docs-remote-ready` of the livespec workbench, GitHub issue ttdua/livespec#98.
Goal: Open deltas in one read and live signals for durable docs.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: durable-docs (#20).
Capabilities (modified specs): durable-docs, domain-contracts; no new capability.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Open deltas in one read and live signals for durable docs.

### In scope (approved)

- Today `DurableDocs.delta(changeId)` reads one change, so the Specs view's "being changed by <change>" badges would call once per open change; and delta writes, discards and lock changes publish nothing (`applyOnMerge` returns `doc.version-created` events), so an open Specs view or Define gate cannot follow them (`30-platform.md` §1b).
- `openDeltas(projectId)`: the draft operations of every change with an unapplied, undiscarded delta, grouped by change, with the item ids each touches; one store query over `docs_delta_ops`; both repositories.
- Events after commit: `doc.delta-changed { changeId, itemIds }` on a delta write or discard, and `doc.locks-changed` when spec locks change; `applyOnMerge`'s `doc.version-created` events published after commit by the service; added to the catalog.

### Out of scope

- The Specs view and Define gate (`ui-specs-view`, `ui-review-shaping-define`).

### Acceptance criteria

- Two open changes are read in one call and each group equals `delta(c)`.
- A change whose delta was applied or discarded is absent.
- Every delta write and discard publishes one `doc.delta-changed` after commit; a refused write publishes nothing.

### Provides to later changes

`openDeltas` and the docs live signals for `ui-specs-view` and `ui-review-shaping-define`.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `durable-docs` #20 (must be merged first)

Unblocks: `ui-review-shaping-define` #53, `ui-specs-view` #57.

### Design references

- [30-platform.md › 1b. Remote functions (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1b-remote-functions-decided)
- [10-user-and-web-ui.md › Durable docs (project knowledge)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#durable-docs-project-knowledge)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `project-settings-remote-ready` (#106)

**Change name:** `project-settings-remote-ready` · **Module:** `remote-functions` · **Wave:** 6

### Follow-up of

Revisits `project-settings` #19 (PR #79). These changes shipped before the remote functions rules (`30-platform.md` §1b, PR #102). The UI screens that build on them need these gaps closed first; the original issues stay closed.

Gaps (evidence on `main`):

- `packages/projects/src/server/app-settings-service.ts:9`: `AppSettingsDeps = Omit<ProjectServiceDeps, "bus" | "ids">`, so app settings changes publish nothing (project settings do publish `project.settings-changed`).

Impact: A screen showing app settings cannot follow a change made in another tab or by the application.

### Start

Open a worktree for the change (`wt switch -c change/project-settings-remote-ready --no-cd`), start pi in it, then send:

```text
/opsx-ff project-settings-remote-ready

Context: change `project-settings-remote-ready` of the livespec workbench, GitHub issue ttdua/livespec#106.
Goal: Publish app settings changes.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: project-settings (#19), app-events (#105).
Capabilities (modified specs): project-settings; no new capability.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Publish app settings changes.

### In scope (approved)

- Today `AppSettingsService.change` publishes nothing (its deps omit the bus), so a screen showing app settings cannot follow a change made elsewhere (`30-platform.md` §1b).
- `change` publishes `app.settings-changed { version, changed }` after commit; the composition root passes the bus.

### Out of scope

- Project settings (they already publish `project.settings-changed`).

### Acceptance criteria

- A successful change publishes one `app.settings-changed` with the new version and the changed field names.
- A refused change publishes nothing.

### Provides to later changes

The live signal for app settings screens.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `project-settings` #19 (must be merged first)
- `app-events` #105 (must be merged first)

Unblocks: `ui-settings-library` #64.

### Design references

- [30-platform.md › 1b. Remote functions (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1b-remote-functions-decided)
- [10-user-and-web-ui.md › Project settings (so far)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#project-settings-so-far)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `repo-workspace-remote-ready` (#107)

**Change name:** `repo-workspace-remote-ready` · **Module:** `remote-functions` · **Wave:** 6

### Follow-up of

Revisits `repo-workspace` #28 (PR #81). These changes shipped before the remote functions rules (`30-platform.md` §1b, PR #102). The UI screens that build on them need these gaps closed first; the original issues stay closed.

Gaps (evidence on `main`):

- `packages/repo-git/src/git-cli/git-cli.ts:44` `clone(url, dir, auth): G<void>` has no progress and no `AbortSignal`; `packages/repo-git/src/workspace/project-clones.ts:50` awaits it as one call and publishes nothing.

Impact: Adding a project in `ui-connections-projects` shows nothing for minutes and cannot be cancelled.

### Start

Open a worktree for the change (`wt switch -c change/repo-workspace-remote-ready --no-cd`), start pi in it, then send:

```text
/opsx-ff repo-workspace-remote-ready

Context: change `repo-workspace-remote-ready` of the livespec workbench, GitHub issue ttdua/livespec#107.
Goal: Clone with progress and cancel.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: repo-workspace (#28).
Capabilities (modified specs): repo-workspace; no new capability.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Clone with progress and cancel.

### In scope (approved)

- Today `GitPort.clone` and `ProjectClones` run one long call with no progress, no event and no cancel, so adding a project shows nothing for minutes and cannot be stopped (`30-platform.md` §1b).
- `clone(url, dir, auth, { signal, onProgress })`: progress parsed from `git clone --progress` (phase and percent), cancel through `AbortSignal` that kills the process and removes the partial directory.
- `ProjectClones` publishes `project.clone-progress { phase, percent }` (throttled) and `project.clone-finished { outcome }`; the events join the domain event catalog.
- `GitPort` contract suite and `InMemoryGit` cover progress and cancel.

### Out of scope

- The add-project screen (`ui-connections-projects`).

### Acceptance criteria

- A cancelled clone leaves no directory and publishes `clone-finished` with outcome `cancelled`.
- Progress events arrive at most once per 250 ms and end at 100 % on success.

### Provides to later changes

Live clone progress for `ui-connections-projects`.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `repo-workspace` #28 (must be merged first)

Unblocks: `ui-connections-projects` #50.

### Design references

- [30-platform.md › 1b. Remote functions (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1b-remote-functions-decided)
- [10-user-and-web-ui.md › Projects](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#projects)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `forge-accounts-remote-ready` (#99)

**Change name:** `forge-accounts-remote-ready` · **Module:** `remote-functions` · **Wave:** 6

### Follow-up of

Revisits `forge-accounts` #31 (PR #78). These changes shipped before the remote functions rules (`30-platform.md` §1b, PR #102). The UI screens that build on them need these gaps closed first; the original issues stay closed.

Gaps (evidence on `main`):

- `packages/forge/src/services/scope-check.ts:14` `check(connection)` calls the forge for one connection and stores nothing; `forge-connections.ts:17` `list()` returns connections without any scope state.
- Connecting an account publishes nothing.

Impact: `ui-connections-projects` would make one network call per row on every render and could not follow a new connection live.

### Start

Open a worktree for the change (`wt switch -c change/forge-accounts-remote-ready --no-cd`), start pi in it, then send:

```text
/opsx-ff forge-accounts-remote-ready

Context: change `forge-accounts-remote-ready` of the livespec workbench, GitHub issue ttdua/livespec#99.
Goal: Show and follow the scope state of every forge connection without calling the forge per row.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: forge-accounts (#31), app-events (#105).
Capabilities (modified specs): forge-accounts; no new capability.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Show and follow the scope state of every forge connection without calling the forge per row.

### In scope (approved)

- Today `ScopeCheck.check(connection)` calls GitHub or Gitea for one connection and stores nothing, so a connections list showing each scope state makes one network call per row on every render, and nothing is published when a connection or its scopes change (`30-platform.md` §1b).
- Store the last `ScopeReport` of each connection with its check time (a `forge` migration); `check` stores the report it returns.
- `ForgeConnections.list()` returns each connection with its stored report and check time, without calling `gh`, `tea` or the forge.
- `ScopeCheck.checkAll(connections)`: checks run concurrently up to a named limit, each report is stored, one failure does not stop the others.
- `connect` and every stored report publish the app event `forge.connection-changed` after commit.

### Out of scope

- The connections screen (`ui-connections-projects`).
- Periodic background checks.

### Acceptance criteria

- Listing connections makes no `gh`, `tea` or forge call and includes the last report.
- `checkAll` of 5 connections never runs more than the limit at once and stores 5 reports.
- A token is still never written to disk or the database.

### Provides to later changes

Stored scope reports, `checkAll` and the connection live signal for `ui-connections-projects`.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `forge-accounts` #31 (must be merged first)
- `app-events` #105 (must be merged first)

Unblocks: `ui-connections-projects` #50.

### Design references

- [30-platform.md › 1b. Remote functions (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1b-remote-functions-decided)
- [10-user-and-web-ui.md › Connections (forge accounts)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#connections-forge-accounts)
- [10-user-and-web-ui.md › Permission check](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#permission-check)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `model-pools-remote-ready` (#108)

**Change name:** `model-pools-remote-ready` · **Module:** `remote-functions` · **Wave:** 6

### Follow-up of

Revisits `model-pools` #34 (PR #91). These changes shipped before the remote functions rules (`30-platform.md` §1b, PR #102). The UI screens that build on them need these gaps closed first; the original issues stay closed.

Gaps (evidence on `main`):

- `packages/model-pools/src/server/pools/model-edits.ts:29-30` `applyScoring` and `reportCacheLoss` change models in the background (called by the decider), and no pool mutation publishes an event (`packages/model-pools/src/server` has no bus).

Impact: `ui-settings-pools` would show stale tiers and scores after the decider rescores a model.

### Start

Open a worktree for the change (`wt switch -c change/model-pools-remote-ready --no-cd`), start pi in it, then send:

```text
/opsx-ff model-pools-remote-ready

Context: change `model-pools-remote-ready` of the livespec workbench, GitHub issue ttdua/livespec#108.
Goal: Publish pool changes.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: model-pools (#34), app-events (#105).
Capabilities (modified specs): model-pools; no new capability.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Publish pool changes.

### In scope (approved)

- Today pool edits, decider scoring (`applyScoring`) and cache-loss reports (`reportCacheLoss`) publish nothing, so a pools screen cannot follow changes made by the decider in the background (`30-platform.md` §1b).
- Every successful pool mutation publishes the app event `pools.changed { scope, agentId?, modelId? }` after commit.
- `listModels()` already returns every model with its thinking levels; offered efforts are derived from them, not read per model.

### Out of scope

- The pools settings screen (`ui-settings-pools`).

### Acceptance criteria

- Adding an agent, editing a model, applying a scoring and reporting a cache loss each publish one `pools.changed`.
- A refused mutation publishes nothing.

### Provides to later changes

The pools live signal for `ui-settings-pools`.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `model-pools` #34 (must be merged first)
- `app-events` #105 (must be merged first)

Unblocks: `ui-settings-pools` #58.

### Design references

- [30-platform.md › 1b. Remote functions (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1b-remote-functions-decided)
- [01-workflow.md › Pools and deciders](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/01-workflow.md#pools-and-deciders)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `usage-remote-ready` (#100)

**Change name:** `usage-remote-ready` · **Module:** `remote-functions` · **Wave:** 6

### Follow-up of

Revisits `usage-metrics` #45. `usage-metrics` was built alongside the remote functions rules (`30-platform.md` §1b, PR #102) and is not reopened; its verify suggestions and the rules leave these gaps.

Gaps (evidence on `main`):

- `UsageQuery` filters by one `changeId`, so `packages/usage/src/server/usage-reports.ts:93` lists the records of each merged change with its own query (verify suggestion S1).
- `invalid-price` (`packages/usage/src/domain/price-validation.ts:8`) and `invalid-settings` carry only a message, so a form cannot mark the field.
- Price, alias and retention changes publish nothing.

Impact: `ui-usage` would read per merged change and could not mark refused fields or follow settings changes.

### Start

Open a worktree for the change (`wt switch -c change/usage-remote-ready --no-cd`), start pi in it, then send:

```text
/opsx-ff usage-remote-ready

Context: change `usage-remote-ready` of the livespec workbench, GitHub issue ttdua/livespec#100.
Goal: Read usage of many changes in one call, with field issues for usage settings.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: usage-metrics (#45), app-events (#105).
Capabilities (modified specs): usage-metrics, domain-contracts; no new capability.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Read usage of many changes in one call, with field issues for usage settings.

### In scope (approved)

- Today `UsageQuery` filters by one `changeId`, so `UsageReports.workflow` reads each merged change's records with its own query (verify suggestion S1 of `usage-metrics`); and `invalid-price` / `invalid-settings` carry only a message, so a form cannot mark the field (`30-platform.md` §1b).
- `UsageQuery.changeIds`: records of any of the given changes, combined with the other filters by AND; in `UsagePort`, `InMemoryUsage` and `describeUsageContract`; `SqliteUsage.list` uses one `change_id in (…)` query and `workflow` reads merged changes' records in one call.
- `invalid-price` and `invalid-settings` carry issues `{ path, message }` (`rates.input`, `from`, `retentionDays`, …), as `projects` does.
- Price, alias and retention changes publish the app event `usage.settings-changed` after commit (requires `app-events`).

### Out of scope

- Usage screens (`ui-usage`).
- Other `UsageQuery` filters.

### Acceptance criteria

- The usage contract suite covers `changeIds` (alone, with other filters, empty list) for the fake and the SQLite adapter.
- Cost per merged change over 20 merged changes reads the records in one call and equals the previous result.
- Every refused price or setting names the field it refers to.

### Provides to later changes

Many-change usage reads, field issues and the usage settings live signal for `ui-usage`.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `usage-metrics` #45 (must be merged first)
- `app-events` #105 (must be merged first)

Unblocks: `ui-usage` #59.

### Design references

- [30-platform.md › 1b. Remote functions (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1b-remote-functions-decided)
- [10-user-and-web-ui.md › Usage and metrics (proposal, modelled on t3code's Usage page)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#usage-and-metrics-proposal-modelled-on-t3codes-usage-page)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## `ui-shell-dialogs-remote-ready` (#109)

**Change name:** `ui-shell-dialogs-remote-ready` · **Module:** `remote-functions` · **Wave:** 7

### Follow-up of

Revisits `ui-shell-dialogs` #49. `ui-shell-dialogs` is implemented but not merged and is not reopened; this change aligns it with `30-platform.md` §1b (PR #102) after it merges.

Gaps (evidence on `main`):

- `ui-shell-dialogs` (#49) is implemented but not merged; it was designed before §1b existed and is not reopened.
- Its remote files (`features/dialogs/remote/{item,draft}.remote.ts`, `features/shell/remote/{attention,project}.remote.ts`) need the `web-remote-platform` checks (structure, tracing, idle streams) and a request-count test once both are merged.

Impact: Every `ui-*` change extends the shell, so it must conform first.

### Start

Open a worktree for the change (`wt switch -c change/ui-shell-dialogs-remote-ready --no-cd`), start pi in it, then send:

```text
/opsx-ff ui-shell-dialogs-remote-ready

Context: change `ui-shell-dialogs-remote-ready` of the livespec workbench, GitHub issue ttdua/livespec#109.
Goal: Align the merged shell and dialogs with the remote functions rules.
Before brainstorming, read the issue and every design section it links. Scope, out of scope,
approved decisions and acceptance criteria in the issue are settled: do not reopen them;
brainstorm only the open questions listed there (none listed: confirm the design and move on).
Merged dependencies to build on: ui-shell-dialogs (#49), web-remote-platform (#103).
Capabilities (modified specs): ui-shell-dialogs; no new capability.
Use the ports and in-memory fakes from domain-contracts for anything owned by another change.
```

### Goal

Align the merged shell and dialogs with the remote functions rules.

### In scope (approved)

- `ui-shell-dialogs` (#49) shipped before `30-platform.md` §1b; this change reviews its remote files against §1b after it is merged and before the first list screen builds on it, without reopening #49.
- Every remote file passes the `web-remote-platform` repository test (location, exports, imported).
- Live queries (`waitingForYou`, `watchItem`) yield versions only, run on the app scope, and survive an idle period through the compiled binary.
- Draft commands keep `.set()`; any form or command that changes data behind a live query reconnects it; any remaining invalidation by default is replaced by an explicit `set`, `refresh` or `requested`.
- A request-count test for the dialog stack: opening a dialog with N related rows makes a fixed number of requests.

### Out of scope

- New dialog kinds or screens.
- Changes to the dialog behaviour the user sees.

### Acceptance criteria

- Every shell and dialog remote function follows §1b, and deviations are fixed or listed with a reason.
- Opening a dialog with 1 and with 20 related rows makes the same number of requests.

### Provides to later changes

A §1b-conformant shell that the `ui-*` changes extend.

### Open questions for the brainstorm

- None. The design is settled; confirm it and move on.

### Dependencies

- `ui-shell-dialogs` #49 (must be merged first)
- `web-remote-platform` #103 (must be merged first)

Unblocks: `ui-connections-projects` #50, `ui-board` #51, `ui-chat` #52, `ui-review-shaping-define` #53, `ui-review-plan-build` #54, `ui-review-ship` #55, `ui-timelines` #56, `ui-specs-view` #57, `ui-settings-pools` #58, `ui-usage` #59, `ui-settings-library` #64.

### Design references

- [30-platform.md › 1b. Remote functions (decided)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#1b-remote-functions-decided)
- [10-user-and-web-ui.md › 5. Dialog stack (decided; supersedes the peek panel)](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/10-user-and-web-ui.md#5-dialog-stack-decided-supersedes-the-peek-panel)

### Conventions

- Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.
- Runtime config comes from `AppConfig` only, adapters are registered in the composition root, logs and spans go through the `Logger`/`Tracer` ports (D29–D31, [30-platform.md › 6](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/30-platform.md#6-config-composition-and-observability)).
- Bun only (`bun`, `bunx`); code, docs and commits in English.
- Design overview: [00-overview.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](https://github.com/ttdua/livespec/blob/main/docs/design/workbench/03-change-breakdown.md).

## Why

The workbench chooses models from agent runtimes, two pools and a decider list, and each project has a mode and a frontier switch, but no screen shows or edits them. The services and the orchestrator provider remote functions are merged and only tests and fixtures reach them. Without a screen the user cannot add a runtime, enable a model or give it a tier, so no worker model can be chosen, and "Settings → Pools" in Add project leads to a page that does not exist (#377).

## What Changes

- The app settings get one path per page under a shared layout: `/settings` (App), `/settings/pools`, `/settings/deciders`, `/settings/skills`, `/settings/mcp`. `?tab=` goes away without a redirect.
- New page **Pools** with three sections:
  - **Agent runtimes:** add a runtime from `knownRuntimes()` or `Custom`, which checks it at once; edit, turn on or off, check again.
  - **Orchestrator models:** built-in and custom providers, their keys, model discovery and the pool models, on the remote functions `orchestrator-providers` already ships.
  - **Worker models:** tier, scores, cache trait, limit and enabled flag of each discovered model, the source of each value, and why a model is not used.
- New page **Deciders:** entries, order, strategy, the fixed `rules` row and the reviewer independence switch.
- New section **Models** in the project settings: mode and frontier switch.
- The Pools page follows `pools.changed` through one live stream.
- "Add one in Settings → Pools" leads to the new page.
- `AGENTS.md` states the rule: one path per function, the query string only for filters and views of the same data. The remaining pages follow in `feature-routes`.
- Selects of the settings forms keep the saved value after a save (`Log level`, `Send logs`, the transport of an MCP server fell back to another value on `main`).
- An edit that moves a provider with authentication `none` to another origin clears a key it still holds.
- The side import of `orchestrator-providers.remote.ts` in `hooks.server.ts` goes away, because a page now imports it.

## Capabilities

### New Capabilities
- `ui-settings-pools`: the Pools page (agent runtimes, orchestrator providers and models, worker models), the Deciders page (entries, strategy, reviewer independence), the project Models section, their remote functions, live refresh and dev fixture.

### Modified Capabilities
- `ui-settings-library`: *Settings areas* gives each settings page its path, adds `Pools` and `Deciders`, and adds the project section `Models`.
- `model-pools`: *Worker agents* clears the stored check when an edit changes the command or the arguments; *Check outcome* drops the result of a check whose command was replaced meanwhile.
- `orchestrator-providers`: *Orchestrator provider remote functions* answers a form for a provider that no longer exists with the result `gone` and the current list, not with an issue.
- `user-journeys`: *Seeding outside the agent* allows the seed function `seedPools`.

## Impact

- `apps/web/src/lib/features/settings/`: new domain, schema, service, remote, hook and component files; the tab parameter code goes; small changes to the project settings view and issue mapping.
- `apps/web/src/routes/settings/`: a layout and five pages; `AGENTS.md`.
- `apps/web/src/lib/shared/domain/`: the board's stamp comparison moves here so both features use it.
- `apps/web/src/lib/server/composition/`: one app singleton for the pool stamps, dev seams for the agent probe, the provider catalog and two read counters.
- `apps/web/src/lib/features/dev-fixture/`: scripted probe and provider catalog, `seedPools`, reset of pool and decider rows.
- `tests/web/settings/`, `tests/e2e/settings-pools.check.ts`, `tests/journeys/settings-*.journey.ts`, `.e2e/cache/`.
- `packages/model-pools/src/domain/validate-agent.ts` and `src/server/pools/agent-pool.ts`: the two check rules. No other package changes.
- No new dependency and no migration.

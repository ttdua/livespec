## Design Summary

Issue ttdua/livespec#58 settles the scope. This file records the design agreed with the owner on 2026-12-14 and its update on 2026-12-24, after `main` moved on.

**Intent.** The user needs one place to see and control what the workbench picks models from: the agent runtimes, the orchestrator's providers and models, the worker models with their tier, scores and traits, the decider list, and each project's mode and frontier switch.

**What changed on `main` since the first design.**

| Then | Now | Effect here |
|---|---|---|
| No settings page | `ui-settings-library` (#64) ships `/settings` with tabs and `/projects/<id>/settings` with sections | Pools and Deciders join that area, Models becomes a section |
| Orchestrator pool limited to pi-ai built-in models | `orchestrator-providers` (#194) ships built-in and custom providers, keys, discovery and their remote functions | The screen covers providers; the old limit is gone |
| Known runtimes planned in #170 | Merged: `pi`, `pig`, `opencode`, `claude` | The list is ready to use |
| Playwright and journeys | One runner, e2e Army, with technical checks and journeys | Checks move to `tests/e2e/*.check.ts` |
| — | #377 (link to `/settings/pools` leads nowhere) and the `reviewerIndependence` toggle (#150) were assigned to #58 | Both are in scope |

**Owner decision (2026-12-24): one path per function.** Pages with different functions have their own path and share a layout with a navigation. The query string is only for filters and for views of the same data. This change moves the app settings to paths; the project settings, Usage and Connections follow in the change `feature-routes`. The dialog stack (`?d=`) stays, because it lies over any page.

**Owner decisions that still hold (2026-12-14).**

- Agent runtimes are their own section. Picking one from the list adds it and checks it at once.
- There is no separate `pi` / `pi-acp` check. This replaces the "Agent prerequisites" item of the issue: a missing or too old tool shows as the runtime's failed check, with the agent's own message.
- The runtime list belongs to `session-pool` (`knownRuntimes()`). The web app holds no runtime command.
- A runtime that is off gives no model to any new session decision. That is the `model-pools` rule; the UI shows it and adds no rule of its own.

**What the user sees.**

- **Settings** has a navigation with `App` (`/settings`), `Pools` (`/settings/pools`), `Deciders` (`/settings/deciders`), `Skills` (`/settings/skills`) and `MCP servers` (`/settings/mcp`).
- **Settings → Pools**, three sections:
  - **Agent runtimes:** add from the list or `Custom`; each runtime shows command, arguments, delivery, limit, on/off, last check; edit and check again.
  - **Orchestrator models:** providers (built-in or custom) with key state, set or clear a key, discover models, and the pool models each serves.
  - **Worker models:** per runtime, each model with tier, scores, cache trait, limit, enabled flag, efforts, value sources, and whether the decider can use it, with the reason when it cannot.
- **Settings → Deciders:** entries, order, strategy, the fixed `rules` row, and the "Prefer another model for reviews" switch.
- **Project settings → Models:** mode and frontier switch.
- The Pools page follows changes of the pools, and the Deciders page those of reviewer independence, made elsewhere without a reload. The decider list has no event.

**Existing requirements involved.**

- Altered: `ui-settings-library` › *Settings areas* (paths instead of `?tab=`, two more pages, one more project section); `model-pools` › *Worker agents* and *Check outcome* (a check never counts for another command); `user-journeys` › *Seeding outside the agent* (one more seed function).
- Used as they are: `model-pools` (agents, checks, edits, sources, eligible models, events), `orchestrator-providers` (all remote functions), `decider-system-one` (entries, reads), `project-settings` (project and app settings, versions), `session-pool` › *Known agent runtimes*, `ui-connections-projects` › *Empty orchestrator pool* (its link `/settings/pools` gets a real target).

**Non-goals.**

- Asking a decider to score a model: no production code does this yet (see Open Questions).
- Removing a runtime (`model-pools` has no removal), and stopping running sessions when one is turned off.
- Editing model cost, `allowTierDown`, or the decider tuning parameters.
- New runtimes or profiles.

**Anti-goals.** Requests that grow with rows; a user value overwritten by a decider; a stored key or decider key value in the browser; runtime knowledge or eligibility rules in the web app.

## Alternatives Considered

### Alternative A: Settings pages with their own paths in the existing settings feature (chosen)
- **Approach**: a shared layout with a navigation, one route per page, in the settings feature with its hooks, messages and fixtures.
- **Pros**: each function has a link of its own; the "Settings → Pools" link works as it is; no code that maps a parameter to a component.
- **Cons**: the existing Skills and MCP pages move, with their tests.
- **Why not chosen**: chosen.

### Alternative B: One more `?tab=` value
- **Approach**: `/settings?tab=pools` beside the shipped tabs.
- **Pros**: the smallest change.
- **Cons**: different functions behind one path, unlike the rest of the app.
- **Why not chosen**: the owner wants one path per function.

### Alternative C: Separate pages for runtimes and worker models too
- **Approach**: split the Pools page further.
- **Pros**: shorter pages.
- **Cons**: a runtime and its models are read together, and adding a runtime would show its result on another page.
- **Why not chosen**: they are one function. Deciders are not: they have their own data and no shared live updates.

## Agreed Approach

Alternative A, with the owner decisions above.

## Key Decisions

- **Known runtime:** added with its profile name as id, its command, arguments and delivery, and limit 1.
- **Runtime edit:** command, arguments, delivery and limit are all editable, because a runtime cannot be removed. A save that changes the command or the arguments checks the runtime again, and `model-pools` clears the old result, so an old `ok` never stands for a new command.
- **Not used:** whether a model can be used comes from the domain's own list. The UI only words the reason.
- **Model edits** send only what the user changed. `model-pools` keeps one source for all scores of a model, so editing one score marks all of them `user`; the form says so.
- **Base URL change:** when the scheme, host or port of a provider with a stored key changes, the user chooses to keep the key or clear it before the save.
- **Reviewer independence** sits in `Deciders`, with one line on what on and off mean. The label promises no more than the setting does: deciders get it as context, and only the rules enforce it.

## Open Questions

None for this change. One gap to track elsewhere: nothing on `main` asks a decider to score a model (`scoreModel` and `applyScoring` have no production caller). A discovered model therefore has no tier, and is not used, until the user sets one here.

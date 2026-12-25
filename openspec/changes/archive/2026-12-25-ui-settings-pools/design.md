## Context

`brainstorm.md` holds the intent and the agreed scope. This file records how the change is built on `main` at `7f27f3f9`.

What exists and is reused:

- `features/settings`: `SettingsPage` (tabs from `?tab=`, `schemas/settings-tab.schema.ts`), `ProjectSettingsPage`, `SettingsField`, `FieldIssues`, `domain/messages.ts` (`FormIssue`, `providerIssues`), `remote/invalid-issues.ts`. Rows are `form.for(id)`, and every mutation re-sets its page query. SvelteKit 3.6.0 drops that query when the form answers with issues (see D13).
- `remote/orchestrator-providers.remote.ts` with eight functions, served only through a side import in `hooks.server.ts`.
- `ModelPools`: `listAgents`, `addAgent`, `editAgent`, `checkAgent`, `listModels`, `editModel`, and `eligibleModels({ role, frontierAllowed })`, the one rule for which models a session may use, slots aside.
- `DeciderList`, `ProjectService.changeSettings`, `AppSettingsService.change` (which takes `reviewerIndependence`), `knownRuntimes()` from the `@livespec/session-pool` root.
- Live patterns: `createBoardStamps` with `isStale` (`<epoch>.<count>`), and `createMutationCover`, which holds back live reads while the page's own mutation runs.
- Dev fixture: `resetFixture`, `seedSettings`, `SettingsDecorators` read counters.

## Goals / Non-Goals

**Goals:**
- A fixed number of remote requests and service calls, whatever the number of rows.
- Limits and scores checked in the browser and again by the domain service.
- An own edit costs one request; a change made elsewhere shows without a reload.

**Non-Goals:**
- Any change under `packages/` besides the two check rules of D5.
- A live stream for the decider list, which publishes no event.

## Decisions

**D1. One route per settings page, in `features/settings`.**
- `routes/settings/+layout.svelte` renders `SettingsLayout`: the title, the navigation and one boundary around the page. The pages are `/settings`, `/settings/pools`, `/settings/deciders`, `/settings/skills` and `/settings/mcp`; each renders one component.
- The links are a list in `domain/settings-pages.ts` (path and label), resolved with `resolve()`, and the current one is found by `page.url.pathname`, as in `ProjectNav`.
- `tab.ts`, `settings-tab.schema.ts` and `use-settings-tab.svelte.ts` go. There is no redirect: only the navigation itself linked to `?tab=`.
- The rule goes into `AGENTS.md`. `feature-routes` applies it to the project settings, Usage and Connections.
- New files sit beside the existing ones, one remote file per resource: `worker-pool.remote.ts` and `deciders.remote.ts`. Rejected: a `settings-pools` feature, which would import most of `settings` across a feature boundary.

**D2. Two pool queries, not one.** The issue asks for one `getPools()` with both pools. `orchestrator-providers` has since fixed `getOrchestratorProviders()` as the read of that side, so this change adds `getWorkerPool()` for runtimes and worker models only. A mutation then re-sets only the side it changed.

**D3. The worker view asks the domain what is usable.**
- `workerPoolView` makes one call each to `listAgents`, `listModels` and `eligibleModels({ role: "main", frontierAllowed: true })`. A model is usable when the last list holds it.
- The pure `notUsedReason(agent, model)` only words why an unusable model is not used: runtime off, check failed, not checked, no longer offered, disabled, no tier.
- Allowing frontier here is right: the frontier switch is per project, and the page is app-wide.
- Efforts come from the pure `offeredEfforts(levels)` of `@livespec/model-pools`.
- Rejected: deriving usability from the agent and model fields, which copies the domain rule.

**D4. Known runtimes.** The remote passes `knownRuntimes()` into the service, so tests pass their own list and no token is needed. Picking one adds id = profile name, limit 1. The browser gets keys and labels from the view and imports nothing from `session-pool`. A repository test takes the commands and packages from `knownRuntimes()` itself and refuses them as literals in `features/settings`, with package versions stripped. Only the short list of package runners (`npx`, `bunx`, `pnpx`) is written in the test.

**D5. Add, then check, in one request.** `addRuntime` calls `addAgent`, then `checkAgent`. A failed check is not a form error: the runtime stays and shows it. `editRuntime` calls `checkAgent` when the command or arguments changed. If the check throws after the write, the service logs it and returns the stored state, so the user can press `Check`. Today `editAgent` keeps `lastCheck`, so the models of a changed command would stay usable during the check and after a throw. Which check counts is an invariant of the agent, so `validateAgentPatch` in `model-pools` clears it. `checkAgent` probes outside the serial queue, so its write also stores nothing when the command or arguments are no longer those it probed. Rejected: clearing it from the web service, which has no write for it. Arguments are one per line, like the MCP server form, so an argument may contain spaces.

**D6. All row actions are forms.** The issue names a `command` for the check. The merged settings pages use `form.for(id)` for every row action, `checkMcpServer` included, and *Settings remote functions* requires it for row edits. Check, on/off, move, enable and remove follow that.

**D7. Score fields are a list.** SvelteKit refuses field names with `-` (`form_field_invalid_name`), and three capability tags and three traits have one. The form therefore sends `scores[i].tag` and `scores[i].value` in the order of `CAPABILITY_TAGS` then `OPERATING_TRAITS`. The domain path `scores.code-review` maps back to `["scores", i, "value"]`.

**D8. Numeric issue segments.** SvelteKit matches an issue to an indexed field only when the segment is a number. `invalidIssues` turns segments of digits into numbers. This also fixes `models.0.id` of the provider form, which no screen has shown so far.

**D9. The edit form works on a snapshot.**
- Opening the form copies the shown values. The inputs and one hidden JSON field `shown` both come from that copy, and the row above keeps following live data.
- The server builds the patch with the pure `modelPatchOf(shown, submitted)`. A rescoring while the form is open can therefore not turn an untouched value into a `user` value.
- SvelteKit keeps the input of a `form.for(id)` instance after a reset and prefers it over a new default. The form is therefore a component mounted only while open, and each opening uses a new instance key. The provider form follows the same rule.
- The section, not the row, owns the open form, so it stays with its refusal when its row is gone. A successful save closes it, because the copy is old from then on.
- An empty score is "unchanged" when the copy had none, and refused when it had one, because `model-pools` cannot clear a score.
- Rejected: comparing with the stored model, which has that race; one hidden field per value.

**D10. Live refresh.**
- `createPoolsStamps(bus, epoch)` counts `pools.changed` per `scope` and is an app singleton. Each view carries the stamp of its side, read before its lists, so a write between the reads costs one extra read and never a missed one.
- `getPoolsVersions` is one `query.live` that yields `{ worker, orchestrator }` stamps.
- The hook re-reads a query when `isStale(view.version, live)` holds. The board's `isStale` moves to `shared/domain/stamp.ts` for this.
- A write between the three reads can leave a model unused without a reason; the view says only "Not used" until the next read, which the stamp triggers.
- Own mutations run inside a `createMutationCover`, because the event can reach the stream before the form's response.
- Rejected: one stamp for both sides, which would re-read the providers after every worker edit.

**D11. Provider origin change.** The pure `originChanged(stored, typed)` compares `URL.origin`, so a change to plain HTTP counts too, and decides on the client whether to ask, when the key state is `set`. "Clear the key" submits the existing `clearOrchestratorProviderKey`; "Keep the key and save" submits the save. Clearing first means the key never reaches the new host. If the save is then refused, the key is gone and the old URL stays; the form says "The key was cleared. Set it again after saving." It is a confirmation, not a rule, so the server does not enforce it. One case cannot be asked: a provider with auth `none` keeps an earlier key, and its key state `not-needed` does not tell. `saveProvider` in the web service therefore clears the key before an edit that moves such a provider to another origin, and says so when the edit is then refused. The guard is `hooks/origin-guard.ts`.

**D12. Discovery.** `discoverOrchestratorModels` lists candidates. For a built-in provider `Add` puts one in the pool. For a custom provider `Declare` opens the edit form with a new model row holding the id, name and context window; the user fills in the maximum output tokens, which no endpoint reports.

**D13. Deciders.** `getDeciders()` returns `listDeciders()`. `invalid-entry` carries `issues` with `field` at the top level of the error, not in `details`, so `deciderIssues` maps it separately. A move computes the new order from the stored list on the server and calls `reorderEntries`. The section owns the open edit form, as in D9, and names a decider that was removed elsewhere in an alert when a row action hits it. Such a refusal is returned as the form's result and not through `invalid()`, because SvelteKit 3.6.0 sends no refreshed query with an answer that has issues; the same holds for runtimes, worker models and providers.

**D14. Reviewer independence.** `saveReviewerIndependence` in `app-settings.remote.ts` sends the shown version and changes only that field. Live updates come from the existing `getAppSettingsVersion`. `useAppSettingsLive` re-reads on every new version, an own save included; it changes to re-read only when the loaded version is behind, and its saves run in a cover. The switch sends the version of the current data, not the one the `App` form pins at load, so two switches in a row both pass. The new comparison also spares the `App` page that request.

**D15. Project Models.** `ProjectSettingsView.project` gains `mode` and `frontier`, read from the project the view already loads, so no call is added. `saveProjectModels` goes through the existing `edit` helper with `expectedVersion`.

**D16. Dev fixture.**
- `UiAdapters` gains `agentProbe` and `providerCatalog`, forwarded to `wireApp`, present only with `LIVESPEC_DEV_FIXTURE=1`.
- The scripted probe answers by command, with counters per agent id:

| Command | Answer |
|---|---|
| `pi-acp` | `model-a` (`off`, `low`, `high`, `xhigh`), `model-b` (`low`, `medium`), then the extra models seeded |
| `broken-acp` | `start-failed` naming the command |
| `old-pi-acp` | `protocol-error`, `pi 1.0.3 is not supported; pi-acp needs pi >= 1.0.4 (Install it with `npm install -g @earendil-works/pi-coding-agent`)`, the text of `crates/pi-acp` |
| `flaky-acp` | fails the first check, then answers like `pi-acp` |
| `decay-acp` | answers the first check like `pi-acp`, then fails |
| other | `start-failed` naming the command |

- One seed command, `seedPools`, covers what journeys need. `knownModels` only teaches the fixture registry an id, so a journey can add that model itself; `seedOrchestratorModel` would add it to the pool. `scorePoolModel` stands in for a decider and is for technical checks only.
- `resetFixture` deletes the pool and decider rows through the store, in two steps: `pool_models` and the decider rows before the settings reset (which deletes agent `pi`, referenced by its models), and `pool_agents` last, because closing the seeded sessions still needs their agent. It also deletes `runtime_tool_reports`, which reference the agents, and publishes one `pools.changed` per scope. This replaces the "public calls only" rule of the first design: a runtime cannot be removed through the API, so journeys would share state, and `main` already resets forge, board and chat rows this way in dev-only code.
- `restoreAppSettings` restores every app setting, not only the root and limits, or a switched-on reviewer independence would leak into later journeys.

**D17. No new UI components.** The settings forms use native inputs with the shared `Button`. The shadcn-svelte additions of the first design are dropped. SvelteKit resets a form after a successful save, and `field.as("select", value)` sets no default option, so a select whose form stays open and showed another value after a save gets `defaultValue` with the stored value. `Outbox retention` did not show the defect, and the role of a new denial row is meant to go back to its default. The same defect on `main` (`Log level`, `Send logs`, the transport of the MCP edit form) is fixed here, because it wrote a wrong value at the next save.

## Risks / Trade-offs

- [The Pools page is long] → Edit forms, scores and discovery results are closed until opened.
- [A check takes up to 30 s, longer than the 10 s mutation cover] → The live stream may re-read once and show the new runtime as "not checked" while the button still says "Checking…". The final response replaces it.
- [One edited score marks all scores of the model as `user`] → `model-pools` behaviour; the form says it before the save.
- [New paths and the new section change pages other journeys open] → Task 3 and task 9 replay the committed cache and re-record stale entries.
- [Recording needs a model] → `E2E_MODEL_*` must be set in the shell; without them tasks 8 and 9 stop and ask.

## Migration Plan

None: no schema or data change. Rollback is reverting the commit.

## Open Questions

None.

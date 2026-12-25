# ui-settings-pools Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md` (decisions D1–D17).

**Goal:** Give each app settings page its own path, add the pages `Pools` and `Deciders`, and add the `Models` section to the project settings.

**Architecture:** The change extends `features/settings`. Pure logic is in `domain/`, services in `server/` return `Result<…, FormIssue[]>`, remote files re-set their page query after every form, hooks hold the forms and the live refresh, and components render. In the domain packages only `model-pools` changes: a check never counts for another command.

**Tech Stack:** SvelteKit 3 remote functions, Svelte 5, Valibot, `bun test`, e2e Army.

## Global Constraints

- `S` below is `apps/web/src/lib/features/settings`, `F` is `apps/web/src/lib/features/dev-fixture`. Tests of `S` are in `tests/web/settings/`, of `F` in `tests/web/dev-fixture/`.
- Under `packages/` only `model-pools/src/domain/validate-agent.ts`, `model-pools/src/server/pools/agent-pool.ts` and their tests change. No new dependency, no lint suppression without the owner's approval.
- Production code has no comment except JSDoc. No type assertions.
- Client code (`domain/`, `schemas/`, `hooks/`, `components/`) imports values only from `@livespec/contracts`, `@livespec/projects/retention` and `valibot`; other packages by `import type`.
- Number inputs use `step="any"` without `min` or `max`, so the messages below show instead of the browser's.
- Forms with a limit, score, command or timeout use `.preflight(<schema>)`.
- Every form re-sets its page query, then refuses with `refuseUnlessGone` (`remote/invalid-issues.ts`). SvelteKit 3.6.0 sends no refreshed query with a form answer that has issues, so a refusal because the entry no longer exists is returned as the result `{ gone: message }`, and the client treats it as not saved: no reset, no close, message at form level.
- A `.svelte` file calls no remote function and drops no call result.
- Messages, verbatim: `Use a whole number of at least 1.`, `Use a number from 0 to 1.`, `Enter a command.`, `<id> is already added.`, `An entry with this id already exists.`, `This runtime no longer exists.` (`agent-not-found`), `This model no longer exists.` (`model-not-found`), `This decider no longer exists.` (`not-found`, added in task 1), and the existing conflict message.
- Each task ends with `task lint` and its tests green, then one commit; task 1 makes two, so the `model-pools` fix stands alone.

## Review Focus

1. A rescoring between opening and saving the model form: the untouched tier stays `decider`. Task 1 patch test, task 2 service test.
2. Issues on `code-review` and on the second provider model row reach their inputs. Task 1.
3. `pools.changed` reaching the stream before the form's response: no second read. Task 8.
4. A key set for the old origin is never sent to the new one without a choice, plain HTTP included. Tasks 1 and 6.
5. `resetFixture` after a timeline seed and after checked runtimes: no foreign key error. Task 4.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `validateAgentPatch` | modified | same signature; the result has no `lastCheck` when `command` or `args` differ | no |
| `isStale` | moved | `(version: string, live: string) => boolean` in `shared/domain/stamp.ts` | no |
| `UnusedReason` | new | `"runtime-off" \| "check-failed" \| "not-checked" \| "not-offered" \| "disabled" \| "no-tier"` | no |
| `notUsedReason` | new | `(agent: Pick<WorkerAgent, "enabled" \| "lastCheck">, model: Pick<WorkerModel, "available" \| "enabled" \| "tier">) => UnusedReason \| null`; first match in the order of the type | no |
| `ModelValues` | new | `{ enabled: boolean; tier: ModelTier \| null; sessionLimit: number \| null; breaksCache: boolean \| null; scores: Readonly<Partial<Record<Scored, number>>> }` | no |
| `modelPatchOf` | new | `(shown: ModelValues, submitted: ModelValues) => Result<ModelPatch, FormIssue[]>`; issue path `["scores", String(i), "value"]` | no |
| `SCORED_TAGS` | new | `[...CAPABILITY_TAGS, ...OPERATING_TRAITS]`; the index `i` of every score field | no |
| `originChanged` | new | `(stored: string, typed: string) => boolean`; `false` when `typed` is not a URL | no |
| `runtimeIssues`, `modelIssues` | new | `runtimeIssues(e: DomainError<string>, added?: { field: "runtime" \| "id"; id: string }) => FormIssue[]` (changed in task 1: the error holds neither the id nor the field, so the add passes them); `modelIssues(e) => FormIssue[]` | no |
| `sameCommandLine` | new | `(a, b: Pick<WorkerAgent, "command" \| "args">) => boolean` in `model-pools`, exported from its root (added in task 1: the edit and the check write share it) | no |
| `schemas/fields.ts` | new | `wholeNumber`, `switchTarget`, `shownVersion`, shared by the new schemas (added in task 1) | no |
| `FormIssue`, `refuseUnlessGone` | modified, new | `FormIssue` gets `gone?: true`; `refuseUnlessGone(issues: readonly FormIssue[]): { readonly gone: string }` throws through `invalidIssues` for any other refusal (added in task 7). The runtime, model, decider and provider forms return `{ gone }` for an entry that no longer exists | no |
| `saveProvider` | modified | same result; clears the key before an edit that moves a provider with stored auth `none` to another origin (added in task 6) | no |
| `deciderIssues` | new | `(e: EntryError) => FormIssue[]`; reads the top-level `issues[].field` | no |
| `runtimeAddSchema` | new | `{ runtime: string, id?, command?, args: lines, skillDelivery?, sessionLimit? }`; the custom fields are required when `runtime` is `custom` | no |
| `runtimeEditSchema`, `runtimeSwitchSchema`, `agentIdFormSchema` | new | `{ agentId, command, args: lines, skillDelivery, sessionLimit }`; `{ agentId, enabled: "true" \| "false" → boolean }`; `{ agentId }` | no |
| `modelFormSchema` | new | `{ agentId, modelId, shown: JSON string → ModelValues, enabled, tier: "" \| ModelTier, sessionLimit?, breaksCache: "" \| "true" \| "false", scores: { tag, value? }[] }` | no |
| `deciderEntrySchema`, `deciderMoveSchema`, `deciderSwitchSchema`, `deciderIdSchema`, `strategySchema` | new | entry `{ originalId?, id, url, model, keyEnv, timeoutMs }`; move `{ id, direction: "up" \| "down" }`; switch `{ id, enabled }`; `{ id }`; `{ strategy }` | no |
| `projectModelsSchema` | new | `{ projectId, expectedVersion, mode, frontier }` | no |
| `reviewerIndependenceSchema` | new | `{ expectedVersion, reviewerIndependence }` | no |
| `PoolsStamps`, `PoolsStampsToken` | new | `{ stamp(scope: "worker" \| "orchestrator"): string; dispose(): void }`; `createPoolsStamps(bus: EventBus, epoch: string)` | no |
| `WorkerPoolView` | new | `{ version: string; choices: { key: string; label: string }[]; runtimes: WorkerRuntimeView[] }` | no |
| `WorkerRuntimeView` | new | `Omit<WorkerAgent, "lastCheck"> & { lastCheck: CheckResult \| null; models: ModelView[] }` | no |
| `ModelView` | new | `ModelValues & { agentId; modelId; available: boolean; efforts: readonly Effort[]; tierSource; scoresSource; breaksCacheSource (each a source or null); used: boolean; reason: UnusedReason \| null }` | no |
| `WorkerPoolDeps` | new | `{ pools: Pick<ModelPools, "listAgents" \| "listModels" \| "eligibleModels" \| "addAgent" \| "editAgent" \| "checkAgent" \| "editModel">; stamps: Pick<PoolsStamps, "stamp">; known: readonly KnownRuntime[]; logger: Logger }` | no |
| worker pool service | new | `workerPoolView(d)`; `addRuntime`, `editRuntime`, `switchRuntime`, `checkRuntime`, `saveModel`: `(d, input) => Promise<Result<void, FormIssue[]>>` | no |
| deciders service | new | `decidersView(list)`, `saveDecider`, `removeDecider`, `switchDecider`, `moveDecider`, `setStrategy` over `Pick<DeciderList, …>` | no |
| `OrchestratorProvidersView` | modified | `+ version: string` | no |
| `ProjectSettingsView.project` | modified | `+ mode: ProjectMode; frontier: boolean` | no |
| `worker-pool.remote.ts` | new | `getWorkerPool` query; `getPoolsVersions` live `{ worker, orchestrator }`; forms `addRuntime`, `editRuntime`, `switchRuntime`, `checkRuntime`, `saveWorkerModel` | no |
| `deciders.remote.ts` | new | `getDeciders` query; forms `saveDecider`, `removeDecider`, `switchDecider`, `moveDecider`, `setDeciderStrategy` | no |
| `saveProjectModels`, `saveReviewerIndependence` | new | forms in `project-settings.remote.ts` and `app-settings.remote.ts` | no |
| settings routes | modified | `/settings`, `/settings/pools`, `/settings/deciders`, `/settings/skills`, `/settings/mcp`; `?tab=` is removed | URL |
| `SETTINGS_PAGES` | new | `readonly { path; label }[]` in `S/domain/settings-pages.ts`, in navigation order; replaces `SETTINGS_TABS`, `parseTab`, `tabSearch` | no |
| `UiAdapters` | modified | `+ agentProbe?: AgentProbe; providerCatalog?: ProviderModelCatalog` | no |
| `SettingsDecorators` | modified | `+ pools?: (s: ModelPools) => ModelPools; deciders?: (s: DeciderList) => DeciderList` | no |
| `seedPools` | new, dev only | `{ knownModels?: string[]; providers?: { id; baseUrl?: string; models?: string[]; key?: boolean }[]; runtimes?: { id; command; checks?: 0..3; off?: boolean; extraModels?: 0..50 }[]; models?: { agentId; modelId; enabled?: boolean; scoring?: { tier: ModelTier; backend?: number } }[]; catalog?: { id; name; contextWindow? }[]; deciders?: { id; url; model; keyEnv; timeoutMs }[]; strategy? }`; `scoring` goes through `applyScoring`, other scores `0.5`; a provider without `baseUrl` is the built-in one; `key` stores `fixture-key` | no |
| `scorePoolModel` | new, dev only | `{ agentId, modelId, tier, backend? }` | no |
| `resetStoredFixture` | new, dev only | `(scope, handles) => Promise<void>`; the one entry for both reset steps, which stay private; it also deletes `runtime_tool_reports` and publishes one `pools.changed` per scope (added in task 4) | no |

---

## Task 1: Pure settings logic — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5
**Difficulty:** Normal
**Blocked by:** none

Files: create `apps/web/src/lib/shared/domain/stamp.ts`, `S/domain/{worker-pool,provider-origin}.ts`, `S/schemas/{worker-pool,decider,project-models,reviewer-independence}.schema.ts`, `tests/web/shared/stamp.test.ts`, `tests/web/settings/{worker-pool-domain,provider-origin,pool-schemas,invalid-issues}.test.ts`; modify `S/domain/messages.ts`, `S/remote/invalid-issues.ts`, `apps/web/src/lib/features/board/hooks/use-board.svelte.ts`, `tests/web/settings/messages.test.ts`, `packages/model-pools/src/domain/validate-agent.ts`, `packages/model-pools/src/server/pools/agent-pool.ts`, `packages/model-pools/tests/domain/validate-agent.test.ts`, `packages/model-pools/tests/server/model-pools.test.ts`; delete `apps/web/src/lib/features/board/domain/stale.ts`, `tests/web/board/stale.test.ts`.

- [ ] **Step 1:** Move `isStale` and its test, update the board import, run `bun test tests/web/board tests/web/shared`; PASS.
- [ ] **Step 2:** Failing `invalid-issues.test.ts`: export `issuePath(path)` and expect `["models","1","name"]` → `["models", 1, "name"]` and `["headers","X-1"]` unchanged. Implement in `invalid-issues.ts` and use it in `invalidIssues`.
- [ ] **Step 3:** Failing `worker-pool-domain.test.ts`:
  - `notUsedReason`: each reason alone; off and no tier together → `runtime-off`; everything fine → `null`.
  - `modelPatchOf`: same tier `broad`, limit 3 → `{ sessionLimit: 3 }`; `backend` 0.4 → 0.9 → `{ scores: { backend: 0.9 } }`; limit 3 → empty → `{ sessionLimit: null }`; nothing changed → `{}`; `backend` 0.4 → absent → issue `["scores", "5", "value"]` with `Use a number from 0 to 1.`; absent in both → no issue.
- [ ] **Step 4:** Failing `provider-origin.test.ts`: another host, port or scheme (`https` → `http`) → `true`; another path, a trailing `/`, the same host in capitals → `false`; `gw.example.com` → `false`.
- [ ] **Step 5:** Failing message tests: `invalid-model` with path `scores.code-review` → `["scores", "11", "value"]`; `agent-exists` → `pi is already added.` on `runtime` or `id`; `invalid-entry` with field `url` → on `url`; `entry-exists` → on `id`; domain texts for limits and scores are replaced by the messages above.
- [ ] **Step 6:** Failing schema tests: limit 0 and 1.5 refused; empty model limit accepted; score 1.2 refused and an absent one accepted; `custom` without a command refused; an argument line `a b` stays one argument; a malformed `shown` refused.
- [ ] **Step 7:** Implement the modules and schemas. Run `bun test tests/web/settings tests/web/shared`; PASS.
- [ ] **Step 8:** Failing `model-pools` tests for the three new scenarios of *Worker agents* and *Check outcome* (a probe that resolves after an `editAgent`), then the changes in `validateAgentPatch` and in the serial write of `check`. Run `bun test packages/model-pools`; PASS. Commit it on its own as `fix(model-pools): clear the check of an agent whose command changed`.
- [ ] **Step 9:** Commit the rest as `feat(web-ui): add the pure logic and schemas of the pools settings`.

---

## Task 2: Services and pool stamps — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Hard
**Blocked by:** Task 1

Files: create `S/server/{pools-stamps,worker-pool.service,deciders.service}.ts`, `tests/web/settings/{pools-stamps,worker-pool.service,deciders.service}.test.ts`; modify `S/server/orchestrator-providers.service.ts`, `S/remote/orchestrator-providers.remote.ts`, `apps/web/src/lib/server/composition/{tokens,wire}.ts`, `tests/web/settings/orchestrator-providers.service.test.ts`, `tests/web/composition/wire.test.ts`.

- [ ] **Step 1:** Failing `pools-stamps.test.ts` on `InMemoryEventBus` with epoch `e`: both start at `e.0`; a worker event moves only `worker`; `dispose` stops counting. Implement; bind `PoolsStampsToken` like `createBoardStamps` in `wire.ts` and assert it resolves in `wire.test.ts`.
- [ ] **Step 2:** Failing `worker-pool.service.test.ts` on `createModelPools` with its fakes:
  - The view makes one `listAgents`, `listModels` and `eligibleModels` call for 2 and for 20 models.
  - Choices follow `known` `one`, `two`, then `Custom`; an added one has `added: true`.
  - For runtimes off, failed, never checked and ok, and models disabled, not offered and without a tier: `used` equals membership in `eligibleModels`, and `reason` is `null` exactly when `used`.
  - A known runtime is stored with limit 1 and checked. A failing check keeps it with code and message. A throwing probe keeps it without a check, logs one error and returns ok.
  - An edit of the limit asks the probe zero times, of the command or arguments once. A new command whose check throws leaves no check and no candidate. Limit 0 → issue on `sessionLimit`, nothing stored.
  - A custom runtime `pi-ai` → issue on `id`, nothing stored. An emptied `backend` → issue on its field, nothing stored.
  - Off: `candidates({ role: "main", frontierAllowed: true })` has no model of the runtime, and `model-a` returns after on.
  - `saveModel` with a changed limit keeps tier source `decider`, also when a scoring ran after `shown` was taken. `applyScoring` after a user score keeps the user's.
  - An unknown model → a form-level issue.
  - A bus event published inside `listAgents` leaves `view.version` behind `stamps.stamp("worker")`.
- [ ] **Step 3:** Implement the service: read the stamp first, then the lists.
- [ ] **Step 4:** Failing `deciders.service.test.ts` on `createDeciderList` with `memoryDeciderStore` and a key in the env: add, edit, remove, switch, move up and down, move at the edge changes nothing, duplicate id, `http://decider.example.com/v1` and a URL with credentials on `url`, strategy, and no key value in `JSON.stringify(view)`. Implement.
- [ ] **Step 5:** Failing test: `orchestratorProvidersView` carries the orchestrator stamp read before `listProviders`. Implement and pass the stamps from the remote. Change its `models.0.id` case to a second row without a name, on `models.1.name`.
- [ ] **Step 6:** Run `bun test tests/web/settings tests/web/composition`; PASS. Commit `feat(web-ui): add the worker pool and decider settings services`.

---

## Task 3: Settings routes and project Models section — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Hard
**Blocked by:** Task 1

Files:
- Create: `apps/web/src/routes/settings/+layout.svelte`, `apps/web/src/routes/settings/{pools,deciders,skills,mcp}/+page.svelte`, `S/components/{SettingsLayout,PoolsPage,DecidersPage,RuntimesSection,OrchestratorSection,WorkerModelsSection,DecidersSection,ProjectModelsSection}.svelte`, `S/domain/settings-pages.ts`, `S/hooks/use-project-models.svelte.ts`, `tests/web/settings/settings-pages.test.ts`.
- Rename: `S/components/{AppTab,SkillsTab,McpTab}.svelte` to `{AppPage,SkillsPage,McpPage}.svelte`.
- Delete: `S/components/SettingsPage.svelte`, `S/domain/tab.ts`, `S/schemas/settings-tab.schema.ts`, `S/hooks/use-settings-tab.svelte.ts`, `tests/web/settings/tab.test.ts`.
- Modify: `apps/web/src/routes/settings/+page.svelte`, `S/components/ProjectSettingsPage.svelte`, `S/server/project-settings.service.ts`, `S/remote/project-settings.remote.ts`, `apps/web/src/lib/features/projects/components/AddProjectForm.svelte`, `AGENTS.md`, `tests/web/settings/{project-settings.service,delete-project}.test.ts`, `tests/e2e/{binary,settings,settings-request-count}.check.ts`, `tests/journeys/{settings-areas,settings-mcp,settings-skills}.journey.ts`, `.e2e/cache/`.

- [ ] **Step 1:** Replace `tab.test.ts` with `settings-pages.test.ts` (five paths and labels in order) and update `project-settings.service.test.ts` (`mode`, `frontier`, still one `projects.get`); FAIL.
- [ ] **Step 2:** Add `SettingsLayout` (from `SettingsPage`, with the boundary around `children`), the layout route and the five pages, each with its `<title>`. `PoolsPage` has three sections and `DecidersPage` one, each only its `h2`. Rename `AppTab`, `SkillsTab` and `McpTab` to `…Page`. The Add project link becomes `resolve("/settings/pools")`; its `href` stays the same, so its tests do not change.
- [ ] **Step 2b:** Add to `AGENTS.md`, Conventions: "Routes: pages with different functions have their own path under a shared layout with a navigation; the query string is only for filters and views of the same data, and `?d=` for the dialog stack."
- [ ] **Step 3:** Add `saveProjectModels` through `edit(projectId, projects.changeSettings(id, expectedVersion, { mode, frontier }))`, its hook, and the section (`h3` `Models`, after `Workflow pack`) with a select `Mode`, a checkbox `Allow frontier models` and "Applies to sessions opened afterwards."
- [ ] **Step 4:** Add a stale version test at the service level: `changeSettings` with version 1 on version 2 → `settings-conflict`, mode unchanged.
- [ ] **Step 5:** Replace every `?tab=` URL in the listed tests, update the two lists in `settings-areas.journey.ts` and add the journey "Switch the settings page". `grep -rn "tab=" apps/web/src tests --include=*.ts --include=*.svelte` finds nothing. Run `bun test tests/web`; PASS.
- [ ] **Step 6:** Replay both browser groups. For each stale entry, re-record that file, format `.e2e/cache` with `bun fmt --no-script .e2e/cache`. Without `E2E_MODEL_*`, stop and ask.
- [ ] **Step 7:** Commit `feat(web-ui): give each settings page its path and add the project Models section`.

---

## Task 4: Dev fixture — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Hard
**Blocked by:** Task 2

Files: create `F/server/{fixture-probe,fixture-catalog,pools-seed,pools-reset}.ts`, `F/schemas/pools-seed.ts`, `tests/web/dev-fixture/{fixture-probe,pools-seed}.test.ts`, `tests/e2e/support/pools-seed.ts`; modify `F/server/{handles,settings-counters,settings-reset}.ts`, `F/remote/fixture.remote.ts`, `apps/web/src/lib/server/composition/{compose,wire,wire-deciders,wire-settings}.ts`, `tests/web/dev-fixture/{dev-adapters,settings-counters,settings-seed}.test.ts`, `tests/journeys/support/seed.ts`, `tests/repo/journeys-check.ts`.

- [ ] **Step 1:** Failing `fixture-probe.test.ts`: the table of D16, counters per agent id, extra models for one id only, `reset()`. Implement the probe and a catalog whose models `seedPools` sets. `knownModels` calls `models.add` only.
- [ ] **Step 2:** Failing `dev-adapters.test.ts` cases: both seams present with the flag, absent without. Forward them through `UiAdapters` to `wireApp`.
- [ ] **Step 3:** Failing counter tests for `pools.listAgents`, `pools.listModels`, `pools.eligibleModels`, `pools.listProviders` and `deciders.listDeciders`. Wrap `ModelPoolsToken` and `DeciderListToken` with `decorated`, and extend the key list in `dev-adapters.test.ts`.
- [ ] **Step 4:** Failing `pools-seed.test.ts` on a migrated test store: a full seed is stored as described, and the reset leaves no row in `pool_models`, `pool_agents`, `decider_entries` and `decider_settings`. Include a store with a checked runtime `pi` and `SeedLedger.agent` set.
- [ ] **Step 5:** Implement `clearPoolValues` (models, deciders, probe, catalog), called before `resetSettingsScenario`, and `clearRuntimes`, called after `resetFixtureState`. Make `restoreAppSettings` restore `projectsRoot`, `limits`, `reviewerIndependence` and `outboxRetentionDays` of version 1.
- [ ] **Step 6:** Add the commands `seedPools` and `scorePoolModel` behind `requireFixtures()`, the helpers, and `seedPools` to `SEED_ALLOWED`.
- [ ] **Step 7:** Run `bun test tests/web/dev-fixture tests/web/composition tests/repo`; PASS. Commit `test(web-ui): seed runtimes, models and deciders through the dev fixture`.

---

## Task 5: Agent runtimes and worker models — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3, Task 4

Files: create `S/remote/worker-pool.remote.ts`, `S/hooks/{pool-mutations.ts,use-pools-live.svelte.ts,use-runtimes.svelte.ts,use-model-form.svelte.ts}`, `S/components/{RuntimeRow,RuntimeAddForm,RuntimeFields,WorkerModelRow,WorkerModelForm,ScoreFields}.svelte`, `tests/repo/settings-runtime-guard.test.ts`, `tests/web/settings/client-imports.test.ts`; modify `S/components/{RuntimesSection,WorkerModelsSection}.svelte`, `S/domain/format.ts`, `S/settings.types.ts`.

- [ ] **Step 1:** Add the remote file. Each form runs its service call, re-sets `getWorkerPool()`, then refuses with `refuseUnlessGone`. `getPoolsVersions` uses `liveValue` over both stamps with `watchAppEvents(bus, ["pools.changed"], () => true)` and compares both fields; it reads the abort signal before its first await.
- [ ] **Step 2:** Add `poolMutations = createMutationCover<void>(…)` and `usePoolsLive`: when a live version arrives or the cover releases, and nothing is covered, refresh each query whose `version` `isStale`. Every pool form of tasks 5 and 6 submits through `poolMutations.run("pools", …)`.
- [ ] **Step 3:** Build the sections. Copy the checks rely on: list items labelled by runtime id and `<agentId>/<modelId>`; buttons `Add runtime`, `Check`, `Turn on`, `Turn off`, `Save`; `Checking…` while pending; `ok · 2 models` or `<code>: <message>`; `Used` or `Not used: <reason>`; `(decider)`, `(user)`, `(seed)`, `(measured)`; `not set`; "Changing one score makes you the source of all scores of this model."
- [ ] **Step 4:** `WorkerModelsSection` owns the open form (ids, copy, instance key) and mounts `WorkerModelForm` only while open, also after its row is gone. A successful save closes it. `useModelForm(model)` takes the copy of `ModelValues` once at mount, uses the instance key `<agentId>/<modelId>#<n>` with a new `n` per opening, and gives the inputs and the hidden `shown` from that copy.
- [ ] **Step 5:** Failing guard test with a fixture source that holds `pi-acp`, then the real tree. The words come from `knownRuntimes()`: each command that is not a package runner, and each argument that names a package, without its version. Add the client import test over `S/{domain,schemas,hooks,components}`; it allows `@livespec/projects/retention`.
- [ ] **Step 6:** Run `task check`; PASS. On `task dev:web` with `LIVESPEC_DEV_FIXTURE=1`: add `pi`, enable a model with a tier, turn the runtime off and on. Commit `feat(web-ui): manage agent runtimes and worker models in the settings`.

---

## Task 6: Orchestrator models section — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Hard
**Blocked by:** Task 5

Files: create `S/hooks/{use-providers.svelte.ts,use-provider-form.svelte.ts,use-discovery.svelte.ts}`, `S/components/{ProviderRow,ProviderForm,ProviderModelRows,ProviderKeyForm,PoolModelForm,DiscoveredModels}.svelte`; modify `S/components/OrchestratorSection.svelte`, `S/domain/{copy,format}.ts`, `apps/web/src/hooks.server.ts`.

- [ ] **Step 1:** Build the rows and forms on the eight existing remote functions, all through `poolMutations`. Labels: `Provider id`, `Name`, `API`, `Base URL`, `Authentication`, `Key header`, header rows, model rows (`Model id`, `Context window`, `Maximum output`, `Reasoning`), `Set key`, `Clear key`, `Discover models`, `Add to pool`, `Declare`, `Remove` with `Confirm`.
- [ ] **Step 2:** `useProviderForm` holds the submit when the key is set and `originChanged`; it shows "The key of <id> would be sent to <origin>." with `Keep the key and save` and `Clear the key and save`. The clear form is mounted while the question is shown, because SvelteKit cannot submit a detached form. The second button awaits it and stops if it is refused. The provider form is mounted per opening, owned by its section and closed by a save, like the model form.
- [ ] **Step 3:** `useDiscovery` keeps the result and the refusal per provider. `Declare` opens the provider form with one more model row.
- [ ] **Step 4:** Remove the side import and its comment. Run `bun test tests/repo/remote-files.test.ts` and `task check`; PASS. Commit `feat(web-ui): manage orchestrator providers, keys and pool models in the settings`.

---

## Task 7: Deciders section — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Normal
**Blocked by:** Task 2, Task 3, Task 4

Files: create `S/remote/deciders.remote.ts`, `S/hooks/{use-deciders,use-reviewer-independence}.svelte.ts`, `S/components/{DeciderRow,DeciderForm,StrategyForm,ReviewerIndependenceForm}.svelte`; modify `S/components/DecidersSection.svelte`, `S/remote/app-settings.remote.ts`, `S/hooks/use-app-settings-live.svelte.ts`, `tests/web/settings/app-settings.service.test.ts`.

- [ ] **Step 1:** Failing service test: a stale version → `settings-conflict` and `reviewerIndependence` unchanged. Add `saveReviewerIndependence`, which changes only that field and re-sets `getAppSettings`.
- [ ] **Step 2:** Add the deciders remote and the components. Buttons `Add decider`, `Save`, `Move up`, `Move down`, `Turn on`, `Turn off`, `Remove`; select `Strategy`; the row `rules — last fallback`; the field `Key variable` with the hint "The name of the environment variable, not the key."
- [ ] **Step 3:** Change `useAppSettingsLive` to refresh only when `getAppSettings().current.version` is behind the live version, with its saves in a cover. `#loadedAt` stays pinned on a live refresh, as today. The switch sends `getAppSettings().current.version`. Label `Prefer another model for reviews`; text: "On: deciders are told to prefer another model than the implementer's, and the rules use one when it is available. Off: any model may review."
- [ ] **Step 4:** Replay `tests/e2e/settings.check.ts` and `tests/e2e/settings-request-count.check.ts`, which cover the changed `App` page hook.
- [ ] **Step 5:** Run `task check`; PASS. Commit `feat(web-ui): manage deciders and reviewer independence in the settings`.

---

## Task 8: Technical checks — implements 8

**Covers:** 8.1
**Difficulty:** Normal
**Blocked by:** Task 5, Task 6, Task 7

Files: create `tests/e2e/settings-pools.check.ts`; modify `.e2e/cache/`.

- [ ] **Step 1:** Request count with `measureRequests` for `/settings/pools` and `/settings/deciders`: one runtime with 2 models, one provider and one decider, then after a reset five runtimes, providers and deciders with 20 models in all. Equal requests and `settingsCalls`.
- [ ] **Step 2:** Own edit with `openLoaded` waiting for `getPoolsVersions`: saving a runtime limit → `["editRuntime"]`, turning reviewer independence on, then off → `["saveReviewerIndependence"]` each.
- [ ] **Step 3:** Live: `scorePoolModel` from a second session shows `broad (decider)`, and the tracker names `getWorkerPool` and not `getOrchestratorProviders`.
- [ ] **Step 4:** A user `backend` 0.9 stays after `scorePoolModel` with 0.3.
- [ ] **Step 5:** Refused edit: open a model form, run `resetFixture` from a second session, save; the open form shows "This model no longer exists.", the list is empty, and the request is `["saveWorkerModel"]`. Before the page opens, hold `getPoolsVersions` and `getAppSettingsVersion` with `context.route`, so only the response can empty the list.
- [ ] **Step 6:** Reopened form: save a limit, run `scorePoolModel` with another tier, open the form again, save another limit; the tier still comes from `decider`.
- [ ] **Step 7:** Record with `task e2e:technical:record -- tests/e2e/settings-pools.check.ts`, format the cache, replay strictly. Commit `test(web-ui): check requests and live updates of the pools settings`.

---

## Task 9: User journeys — implements 9

**Covers:** 9.1, 9.2
**Difficulty:** Normal
**Blocked by:** Task 5, Task 6, Task 7, Task 8

Files: create `tests/journeys/{settings-runtimes,settings-models,settings-providers,settings-deciders,settings-project-models}.journey.ts`; modify `.e2e/cache/`.

- [ ] **Step 1:** Write one journey per row marked "journey" below. Each opens `/`, resets, seeds, then acts with `agent.act` and checks with `expect`. Seeds that are not obvious:
  - "Checking again": `flaky-acp` with `checks: 1`.
  - "Failed runtime check is the reason": `decay-acp` with `checks: 2` and a scored, enabled `model-a`.
  - "Turning a runtime on again": the runtime is seeded with `off: true`.
  - "Model used by a project is not removed": `seedProject`, which uses `fixture/m-1`.
  - "Adding a pool model" and "Adding a discovered model": `seedPools` with the provider `anthropic` and `knownModels`.
  - "New host asks about the key" and "Clearing the key before the host changes": a custom provider with `key: true`.
  - "Declaring a discovered model": a custom provider with `key: true` and a `catalog`.
- [ ] **Step 2:** Run `bun test tests/repo/journeys.test.ts`; PASS.
- [ ] **Step 3:** Record with `task e2e:journeys:record -- --workers 1`, format the cache, then `task e2e` and `task check`; PASS.
- [ ] **Step 4:** Commit `test(web-ui): add the pools settings journeys with their recorded cache`.

---

## Scenario → test

| Scenario | Test |
|---|---|
| Pools page / Sections of the Pools page | journey `settings-runtimes.journey.ts` |
| Pools page / Add project leads to the Pools page | journey `settings-runtimes.journey.ts` |
| Runtime list / Adding a known runtime | journey `settings-runtimes.journey.ts` |
| Runtime list / Adding a custom runtime | journey `settings-runtimes.journey.ts` |
| Runtime list / Runtime already added | journey `settings-runtimes.journey.ts` |
| Runtime list / Reserved runtime id is refused | `worker-pool.service.test.ts` |
| Runtime list / Offered runtimes follow the known runtimes | `worker-pool.service.test.ts` |
| Runtime list / No runtime command in the settings feature | `settings-runtime-guard.test.ts` |
| Runtime check / Added runtime is checked | journey `settings-runtimes.journey.ts` |
| Runtime check / Runtime that cannot start | journey `settings-runtimes.journey.ts` |
| Runtime check / Too old pi is reported by the check | journey `settings-runtimes.journey.ts` |
| Runtime check / Checking again | journey `settings-runtimes.journey.ts` |
| Runtime check / Check that throws keeps the runtime | `worker-pool.service.test.ts` |
| Runtime settings / Editing a runtime limit | journey `settings-runtimes.journey.ts` |
| Runtime settings / Invalid runtime limit is refused | journey `settings-runtimes.journey.ts` |
| Runtime settings / Limit is refused by the server too | `worker-pool.service.test.ts` |
| Runtime settings / Changed command is checked again | journey `settings-runtimes.journey.ts` |
| Runtime settings / Old check does not stand for a new command | `worker-pool.service.test.ts` |
| Runtime settings / Limit change runs no check | `worker-pool.service.test.ts` |
| Runtime switch / Turning a runtime off | journey `settings-runtimes.journey.ts` |
| Runtime switch / Turning a runtime on again | journey `settings-runtimes.journey.ts` |
| Runtime switch / Models of an off runtime are not candidates | `worker-pool.service.test.ts` |
| Worker model list / Model values and sources | journey `settings-models.journey.ts` |
| Worker model list / New model needs a tier | journey `settings-models.journey.ts` |
| Worker model list / Failed runtime check is the reason | journey `settings-models.journey.ts` |
| Worker model list / Used agrees with the domain | `worker-pool.service.test.ts` |
| Worker model edits / A user score replaces the decider's | journey `settings-models.journey.ts` |
| Worker model edits / Decider does not override a user score | `worker-pool.service.test.ts`, `settings-pools.check.ts` |
| Worker model edits / Untouched values keep their source | journey `settings-models.journey.ts` |
| Worker model edits / Rescoring while the form is open | `worker-pool.service.test.ts`, `settings-pools.check.ts` |
| Worker model edits / Making a model usable | journey `settings-models.journey.ts` |
| Worker model validation / Score outside the range is refused | journey `settings-models.journey.ts` |
| Worker model validation / Emptied score is refused | `worker-pool-domain.test.ts`, `worker-pool.service.test.ts` |
| Worker model validation / Invalid model limit is refused | journey `settings-models.journey.ts` |
| Orchestrator providers / Adding a built-in provider | journey `settings-providers.journey.ts` |
| Orchestrator providers / Adding a custom provider | journey `settings-providers.journey.ts` |
| Orchestrator providers / Invalid provider is refused | journey `settings-providers.journey.ts` |
| Orchestrator providers / Invalid model row is named | `provider-key-origin.test.ts`, `invalid-issues.test.ts` |
| Orchestrator providers / Repeated header is refused | journey `settings-providers.journey.ts`, `orchestrator-providers.service.test.ts` |
| Orchestrator providers / Removing a provider | journey `settings-providers.journey.ts` |
| Orchestrator providers / Provider in use is not removed | journey `settings-providers.journey.ts` |
| Provider keys in the settings / Setting a provider key | journey `settings-providers.journey.ts` |
| Provider keys in the settings / Clearing a provider key | journey `settings-providers.journey.ts` |
| Provider keys in the settings / New host asks about the key | journey `settings-providers.journey.ts` |
| Provider keys in the settings / Clearing the key before the host changes | journey `settings-providers.journey.ts` |
| Provider keys in the settings / Weaker scheme asks too | `settings-pools.check.ts`, `provider-origin.test.ts` |
| Provider keys in the settings / Same origin asks nothing | `settings-pools.check.ts`, `provider-origin.test.ts` |
| Hidden provider keys / Hidden key is not sent to a new origin | journey `settings-providers.journey.ts`, `provider-key-origin.test.ts` |
| Orchestrator pool models / Adding a pool model | journey `settings-providers.journey.ts` |
| Orchestrator pool models / Unknown pool model is refused | journey `settings-providers.journey.ts` |
| Orchestrator pool models / Removing a pool model | journey `settings-providers.journey.ts` |
| Orchestrator pool models / Model used by a project is not removed | journey `settings-providers.journey.ts` |
| Orchestrator pool models / Adding a discovered model | journey `settings-providers.journey.ts` |
| Orchestrator pool models / Declaring a discovered model | journey `settings-providers.journey.ts` |
| Orchestrator pool models / Failed discovery is shown | journey `settings-providers.journey.ts` |
| Decider entries / Rules row is fixed | journey `settings-deciders.journey.ts` |
| Decider entries / Adding a decider | journey `settings-deciders.journey.ts` |
| Decider entries / Plain HTTP decider is refused | journey `settings-deciders.journey.ts` |
| Decider entries / Duplicate decider id is refused | `deciders.service.test.ts` |
| Decider entries / Editing a decider | journey `settings-deciders.journey.ts` |
| Decider entries / Moving a decider up | journey `settings-deciders.journey.ts` |
| Decider entries / Turning a decider off | journey `settings-deciders.journey.ts` |
| Decider entries / Removing a decider | journey `settings-deciders.journey.ts` |
| Decider entries / Decider read has no key value | `deciders.service.test.ts` |
| Decider strategy / Setting the strategy | journey `settings-deciders.journey.ts` |
| Reviewer independence / Turning reviewer independence on | journey `settings-deciders.journey.ts` |
| Reviewer independence / Two switches in a row | `settings-pools.check.ts` |
| Reviewer independence / Stale reviewer independence is refused | `settings-pools.check.ts`, `app-settings.service.test.ts` |
| Project models / Changing the mode | journey `settings-project-models.journey.ts` |
| Project models / Turning frontier on | journey `settings-project-models.journey.ts` |
| Project models / Stale project models are refused | `settings.check.ts`, `project-models.test.ts` |
| Pools stay current / Decider scoring appears live | `settings-pools.check.ts` |
| Pools stay current / Worker change leaves the providers alone | `settings-pools.check.ts`, `pools-stamps.test.ts` |
| Pools stay current / Write between the reads is not missed | `worker-pool.service.test.ts` |
| Own edits cost one request / Own edit makes one request | `settings-pools.check.ts` |
| Pools remote functions / Pools requests do not grow with rows | `settings-pools.check.ts`, `worker-pool.service.test.ts` |
| Pools remote functions / Refused edit refreshes the list | `settings-pools.check.ts` |
| Pools dev fixture / Journeys need no agent installed | `pools-seed.test.ts`, `fixture-probe.test.ts` |
| Pools dev fixture / Reset empties the pools | `pools-seed.test.ts` |
| Pools dev fixture / Built executable has no scripted probe | `dev-adapters.test.ts` |
| Orchestrator provider remote functions / Key form never echoes the key | `settings-pools.check.ts`, `orchestrator-providers.service.test.ts` |
| Orchestrator provider remote functions (three unchanged scenarios) | `settings-providers.journey.ts`, `settings-pools.check.ts` (refused discovery), `orchestrator-providers.service.test.ts` |
| Worker agents and Check outcome (three new scenarios) | `packages/model-pools/tests/server/model-pools.test.ts` |
| Settings areas (changed, and Switch the settings page) | `settings-areas.journey.ts`, `settings.check.ts` |
| Seeding outside the agent (changed) | `tests/repo/journeys.test.ts` |

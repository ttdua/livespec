## 1. Provider domain and registry store

Blocked by: none

- [x] 1.1 Domain values in `packages/model-pools/src/domain/orchestrator-providers.ts`: `ProviderId`, `ProviderWire`, `ProviderAuthMode`, `KeyHeader`, `ProviderModel`, `OrchestratorProvider` (builtin | custom union), `KeyState`, `splitOrchestratorModelId`
- [x] 1.2 Pure `validateProvider(input, builtinIds)` returning `invalid-provider` with issues per field path (id pattern, builtin/custom id rule, name, base URL, secret header names, empty headers, `x-api-key` outside the Anthropic wire, model ids and limits), with tests for every rule of "Provider validation"
- [x] 1.3 Pure decisions with tests: `decideAddOrchestratorModel` (`unknown-provider`, `unknown-model`, `model-exists`), `decideRemoveProvider` and `decideEditProvider` (`provider-in-use` with models); export from the package root
- [x] 1.4 Migration `202612300000_pools_orchestrator_providers` (table `pool_orchestrator_providers (id, data)`) and migration test
- [x] 1.5 Repository methods `listProviders`, `findProvider`, `insertProvider` (`provider-exists`), `saveProvider`, `removeProvider` in the in-memory and SQLite repositories, with parsing of stored JSON, covered by the shared repository contract suite

## 2. Credential file store

Blocked by: none

- [x] 2.1 Export `AtomicFs` and `nodeAtomicFs` from `@livespec/config` and add `@livespec/config` to `@livespec/model-pools` dependencies
- [x] 2.2 `fileCredentialStore(path, fs?)` in `packages/model-pools/src/adapters/credential-file.ts` implementing pi-ai `CredentialStore` (`read`, `list`, `modify`, `delete`), file format version 1, atomic write with mode `0600`, serialised writes, malformed file rejects and is not overwritten; tests on a temp dir (mode, round trip, delete, malformed file)
- [x] 2.3 `inMemoryCredentialStore()` fake in `packages/model-pools/src/fakes/`, tested against the same behaviour as 2.2 (read, list, modify, delete)

## 3. Provider model catalog (discovery adapter)

Blocked by: 1, 2

- [x] 3.1 `ProviderModelCatalog` port and `httpProviderModelCatalog({ fetch, timeoutMs })` in `packages/model-pools/src/adapters/provider-catalog.ts`: `GET {baseUrl}/models`, key header placement, `anthropic-version` on the Anthropic wire, endpoint filter by wire, `context_length` mapping, failure reasons `http-status`, `network`, `timeout`, `invalid-response`; tests against a local `Bun.serve` endpoint
- [x] 3.2 Scripted provider model catalog fake in `packages/model-pools/src/fakes/`

## 4. Orchestrator pool service with providers and keys

Blocked by: 1, 2, 3

- [x] 4.1 `OrchestratorModelUsage` and `BuiltinCatalog` ports with static fakes; `ModelPoolsDeps` gains `credentials`, `catalog`, `usage`, `builtin`
- [x] 4.2 Provider commands in `packages/model-pools/src/server/pools/orchestrator-providers.ts`: `registerProvider`, `editProvider`, `removeProvider` (deletes the key after the row), `setProviderKey`, `clearProviderKey`, `discoverProviderModels`, `listProviders` (key state, pool models), `findProvider`, `builtinProviderChoices`; spans with `provider.id` and `error.code`; `pools.changed` per "Pool change events"
- [x] 4.3 Rework `orchestrator-pool.ts`: add checks the registry (`unknown-provider`, `unknown-model`), remove returns `Async<void, "model-in-use">` through the usage port
- [x] 4.4 Service tests for every scenario of "Orchestrator provider registry", "Providers in use", "Provider keys", "Keys stay secret" (recording logger and tracer), "Model discovery" failures through the service, and the modified "Orchestrator pool", "Traced pool commands" and "Pool change events" scenarios

## 5. Orchestrator model source over pi-ai

Blocked by: 4

- [x] 5.1 `piProviderOf(provider)` in `packages/model-pools/src/adapters/pi-providers.ts`: built-in from `@earendil-works/pi-ai/providers/all`; custom with `createProvider`, the lazy wire API and an `apiKey` auth that never reads `ctx.env` (key placement per key header, placeholder for auth `none`)
- [x] 5.2 `createOrchestratorModelSource({ pools, credentials, authContext })` in `packages/model-pools/src/adapters/pi-model-source.ts`: one `MutableModels`, `check` answering `not-in-pool`, `unknown-provider`, `no-credential` or ready, syncing providers before ready
- [x] 5.3 Tests for every scenario of "Orchestrator model source", including a `Bun.serve` OpenAI-compatible endpoint receiving the completion with `Authorization: Bearer <key>` and `OPENAI_API_KEY` set in `process.env` giving `no-credential`

## 6. Project orchestrator model guard

Blocked by: none

- [x] 6.1 `OrchestratorModelGuard` port in `packages/projects/src/server/guard.ts`, `ProjectServiceDeps.modelGuard`, error code `model-not-in-pool` in `ProjectErrorCode`, accepting guard fake in `@livespec/projects/fakes`
- [x] 6.2 Guard calls in `addProject` and `changeSettings` outside the unit, after settings validation and after the pack guard, skipped for a stale version or an unchanged model; tests for every scenario of "Orchestrator model guard"

## 7. Composition root wiring

Blocked by: 5, 6

- [ ] 7.1 `wire.ts`: model pools built with `fileCredentialStore(<data dir>/orchestrator-credentials.json)`, `httpProviderModelCatalog`, the usage adapter over the project service and the built-in provider ids; project service gets the model guard over the model pools service; both resolved lazily; `AppAdapters` gains `orchestratorCredentialsPath` and optional `providerCatalog` and `credentials` overrides; `compose.ts` passes the path from the data dir
- [ ] 7.2 `wire-orchestrator.ts`: the runtime opens with `createOrchestratorModelSource` over the model pools service, the credentials and `isolatedAuthContext`, replacing `unavailableModelSource`
- [ ] 7.3 `add-project.ts` maps `model-not-in-pool` to the `model` field; the project settings service and `domain-error.ts` map it for settings changes; tests in `tests/web/projects/` and `tests/web/settings/`
- [ ] 7.4 `AppAdapters.orchestratorModelGuard` override; existing wiring tests that add projects with refs outside a pool pass the accepting guard, `compose` tests seed a provider and pool model; repo invariant tests (`tests/repo/model-pools-*`) updated for the new exports and dependency
- [ ] 7.5 `tests/web/composition` tests: "Model pools service uses the app store and limits", "Orchestrator keys live in the data directory", "Project and pool guard each other", "Data directory from before the orchestrator providers migration", "App wiring before providers exist", "App wiring uses the orchestrator pool"

## 8. Remote functions for providers

Blocked by: 7

- [ ] 8.1 Valibot schemas in `apps/web/src/lib/features/settings/schemas/orchestrator-provider.schema.ts` (provider form, key form with `_key`, pool model form, discovery argument) with schema tests
- [ ] 8.2 `apps/web/src/lib/features/settings/server/orchestrator-providers.service.ts`: view mapping and refusal → form issues mapping, with tests in `tests/web/settings/` (including that no view or issue carries a submitted key)
- [ ] 8.3 `apps/web/src/lib/features/settings/remote/orchestrator-providers.remote.ts`: `getOrchestratorProviders`, `saveOrchestratorProvider`, `removeOrchestratorProvider`, `setOrchestratorProviderKey`, `clearOrchestratorProviderKey`, `addOrchestratorPoolModel`, `removeOrchestratorPoolModel`, `discoverOrchestratorModels`; each mutation re-sets the query

## 9. Dev fixtures and journeys

Blocked by: 7

- [ ] 9.1 Dev fixture: seed custom provider `fixture` (auth `api-key` without a stored key, `openai-completions`, `http://127.0.0.1:1`) declaring `m-1`, add pool model `fixture/m-1`, and use `pi-ai`/`fixture/m-1` in every seeded project (`seed-projects.ts`, `settings-seed.ts`, `*-seed-ports.ts`)
- [ ] 9.2 `seedOrchestratorModel` registers the model's provider first (built-in when pi-ai knows it, otherwise a custom provider with auth `api-key` and no key declaring the model); reset removes projects, then pool models, then providers
- [ ] 9.3 `tests/web/dev-fixture` test for "Dev fixture projects use a pool model"; existing dev-fixture tests pass; `bun run test:journeys:replay` passes with the existing cache (no new user-facing scenario, so no new journey)

## 10. Gate

Blocked by: 8, 9

- [ ] 10.1 `bun run check` passes

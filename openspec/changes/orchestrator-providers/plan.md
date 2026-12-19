# Orchestrator Providers Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Give the orchestrator its own provider registry and livespec-owned API keys, and wire the real `OrchestratorModelSource` in place of `unavailableModelSource`.

**Architecture:** Providers and orchestrator models form one orchestrator pool aggregate in `@livespec/model-pools` (pure `domain/` decisions, `server/` services, `adapters/` for pi-ai, HTTP and the key file). Consistency with `@livespec/projects` goes through two ports wired lazily in the composition root. The model source syncs registered providers into one isolated pi-ai `Models` at each check.

**Tech Stack:** Bun, TypeScript, Kysely/SQLite, pi-ai 1.8.0 (`createModels`, `createProvider`, `CredentialStore`), SvelteKit remote functions, Valibot, `bun:test`.

## Global Constraints

- pi-ai 1.8.0 as is; no new external dependency; exact versions; `bun` only.
- `domain/` imports neither Kysely, `@agentclientprotocol/sdk` nor pi-ai (existing "Domain stays pure" test).
- No key in any read result, log line, span name or attribute, error message or error details.
- Every `Models` the orchestrator gets is built with `isolatedAuthContext`; adapters never call `ctx.env`.
- Credential file `<data dir>/orchestrator-credentials.json`, mode `0600`, atomic writes.
- Lint strict for production code; no new suppression without an owner-approved `lint/exceptions.json` entry.
- TDD: every step pair is failing test → implementation.

## Review Focus

- A provider base URL with a trailing slash (`https://x/v1/`) → stored trimmed by `validateProvider`, so requests and discovery never hit `//models`; test in Task 1, plus the completion path in Task 5.
- A model id containing `/` (`commandcode/deepseek/deepseek-v4-pro`) → split at the first `/` only, in add, check and remove; test in Task 1 and Task 5.
- Two concurrent `setProviderKey` calls for different providers → both keys survive (serialised read-modify-write); test in Task 2.
- A custom provider header name that differs only by case from a secret header (`X-Api-Key`) → refused; test in Task 1.
- Removing a provider whose key delete fails after the row is gone → the command still succeeds and logs a warning without the key; test in Task 4.
- Discovery answered by a cross-origin redirect → not followed, no key sent elsewhere; test in Task 3.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ProviderWire` | new | `"openai-completions" \| "openai-responses" \| "anthropic-messages"` | yes (package root) |
| `ProviderAuthMode` | new | `"api-key" \| "none"` | yes |
| `KeyHeader` | new | `"authorization" \| "x-api-key"` | yes |
| `ProviderModel` | new | `Readonly<{ id: string; name: string; contextWindow: number; maxTokens: number; reasoning: boolean }>` | yes |
| `OrchestratorProvider` | new | `Readonly<{ kind: "builtin"; id: string; name: string }> \| Readonly<{ kind: "custom"; id: string; name: string; wire: ProviderWire; baseUrl: string; headers: Readonly<Record<string,string>>; auth: ProviderAuthMode; keyHeader: KeyHeader; models: readonly ProviderModel[] }>` | yes |
| `KeyState` | new | `"set" \| "not-set" \| "not-needed"` | yes |
| `ProviderView` | new | `OrchestratorProvider & Readonly<{ keyState: KeyState; poolModels: readonly OrchestratorModel[] }>` | yes |
| `DiscoveredModel` | new | `Readonly<{ id: string; name: string; contextWindow?: number }>` | yes |
| `DiscoveryFailureReason` | new | `"http-status" \| "network" \| "timeout" \| "invalid-response"` | yes |
| `splitOrchestratorModelId` | new | `(modelId: string) => { provider: string; id: string } \| undefined` (split at first `/`) | yes |
| `validateProvider` | new | `(input: unknown, builtinIds: ReadonlySet<string>) => Result<OrchestratorProvider, DomainError<"invalid-provider">>` (`details.issues: {path,message}[]`) | yes |
| `decideAddOrchestratorModel` | new | `(modelId: string, providers: readonly OrchestratorProvider[], pool: readonly OrchestratorModel[], builtinServes: (providerSlashId: string) => boolean) => Result<void, DomainError<"unknown-provider"\|"unknown-model"\|"model-exists">>` | yes |
| `decideRemoveProvider` | new | `(providerId: string, pool: readonly OrchestratorModel[]) => Result<void, DomainError<"provider-in-use">>` (`details.models: string[]`) | yes |
| `decideEditProvider` | new | `(next: OrchestratorProvider, pool: readonly OrchestratorModel[]) => Result<void, DomainError<"provider-in-use">>` (custom only: pool models of `next.id` whose id `next.models` no longer declares) | yes |
| `PoolsRepository` | modified | `+ listProviders(): Promise<readonly OrchestratorProvider[]>; findProvider(id): Promise<OrchestratorProvider \| undefined>; insertProvider(p): Promise<Result<void, DomainError<"provider-exists">>>; saveProvider(p): Promise<void>; removeProvider(id): Promise<boolean>` | no |
| `pool_orchestrator_providers` table | new | `id text primary key, data text not null` (JSON of the provider without id), migration `202612300000_pools_orchestrator_providers` | no |
| `orchestrator-credentials.json` | new | `{ "version": 1, "credentials": { [providerId]: { "type": "api_key", "key": string } } }`, mode `0600` | yes (file format) |
| `fileCredentialStore` | new | `(path: string, fs?: AtomicFs) => CredentialStore` (pi-ai) | yes (`./server`) |
| `AtomicFs`, `nodeAtomicFs` | modified (exported) | existing shapes in `packages/config/src/file-store.ts` | yes |
| `ProviderModelCatalog` | new | `{ list(provider: OrchestratorProvider & {kind:"custom"}, key: string \| undefined): Async<readonly DiscoveredModel[], "discovery-failed"> }` | yes |
| `httpProviderModelCatalog` | new | `(opts?: { fetch?: typeof fetch; timeoutMs?: number }) => ProviderModelCatalog` (default 10 000 ms) | yes (`./server`) |
| `OrchestratorModelUsage` | new | `{ projectsUsing(modelId: string): Promise<readonly { id: string; name: string }[]> }` | yes |
| `BuiltinCatalog` | new | `{ providers(): readonly { id: string; name: string }[]; models(providerId: string): readonly DiscoveredModel[] }` (serving a model stays `ModelRegistry.lookup`) | yes |
| `ModelPoolsDeps` | modified | `+ credentials: CredentialStore; catalog: ProviderModelCatalog; usage: OrchestratorModelUsage; builtin: BuiltinCatalog` | no |
| `modelUnavailableError` | new | `(reason: "not-in-pool" \| "unknown-provider" \| "no-credential") => DomainError<"model-unavailable">` with message `orchestrator model unavailable: <reason>` and `details.reason`, private to `adapters/pi-model-source.ts`, equal to the orchestrator's `modelUnavailable` (Task 7 test) | no |
| `ModelPools` | modified | `+ registerProvider(input: unknown): Async<OrchestratorProvider, "invalid-provider"\|"provider-exists">; editProvider(input: unknown): Async<OrchestratorProvider, "invalid-provider"\|"provider-not-found"\|"provider-in-use">; removeProvider(id): Async<void, "provider-not-found"\|"provider-in-use">; setProviderKey(id, key: string): Async<void, "provider-not-found"\|"invalid-provider">; clearProviderKey(id): Async<void, "provider-not-found">; discoverProviderModels(id): Async<readonly DiscoveredModel[], "provider-not-found"\|"no-credential"\|"discovery-failed">; listProviders(): Promise<readonly ProviderView[]>; builtinProviderChoices(): readonly {id,name}[]; findProvider(id): Promise<OrchestratorProvider \| undefined>`; `addOrchestratorModel` error union `+ "unknown-provider"`; `removeOrchestratorModel(modelId): Async<void, "model-in-use">` | no |
| `piBuiltinCatalog` | new | `() => BuiltinCatalog` over `@earendil-works/pi-ai/providers/all` | yes (`./server`) |
| `createOrchestratorModelSource` | new | `(deps: { pools: Pick<ModelPools,"listOrchestrator"\|"findProvider">; registry: ModelRegistry; credentials: CredentialStore; authContext: AuthContext }) => { models(): Models; check(ref: ModelRef): Promise<Result<{provider:string; modelId:string}, DomainError<"model-unavailable">>> }` (`details.reason` as orchestrator) | yes (`./server`) |
| `OrchestratorModelGuard` | new | `{ check(ref: ModelRef): Async<void, "model-not-in-pool"> }` | yes (`@livespec/projects`) |
| `ProjectServiceDeps.modelGuard` | new | `readonly modelGuard?: OrchestratorModelGuard` | no |
| `ProjectErrorCode` | modified | `+ "model-not-in-pool"` | yes |
| `AppAdapters` | modified | `+ orchestratorCredentialsPath?: string; orchestratorCredentials?: CredentialStore; providerCatalog?: ProviderModelCatalog; orchestratorModelGuard?: OrchestratorModelGuard`; credentials: override, else `fileCredentialStore(path)` (both absent: resolution throws "the orchestrator credentials path is not set") | no |
| `OrchestratorCredentialsToken`, `OrchestratorModelSourceToken` | new | `token<CredentialStore>`, `token<ReturnType<typeof createOrchestratorModelSource>>` in `tokens.ts` | no |
| Fakes | new | `inMemoryCredentialStore(initial?: Record<string,string>)`, `scriptedProviderCatalog(answer)`, `staticModelUsage(map: Record<string, {id,name}[]>)`, `staticBuiltinCatalog(entries)` from `@livespec/model-pools/fakes`; `acceptingModelGuard()` and `poolModelGuard(ids)` from `@livespec/projects/fakes` | yes (test entries) |
| Remote functions | new | `getOrchestratorProviders` (query → `{ providers: ProviderView[]; builtin: {id,name}[] }`), forms `saveOrchestratorProvider`, `removeOrchestratorProvider`, `setOrchestratorProviderKey` (`providerId`, `_key`), `clearOrchestratorProviderKey`, `addOrchestratorPoolModel` (`modelId`, `notes?`), `removeOrchestratorPoolModel` (`modelId`), command `discoverOrchestratorModels(providerId) → DiscoveredModel[]` in `apps/web/src/lib/features/settings/remote/orchestrator-providers.remote.ts` | yes (web) |

---

## Task 1: Provider domain and registry store — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/model-pools/src/domain/orchestrator-providers.ts`, `packages/model-pools/src/domain/orchestrator-providers.test.ts`, `packages/model-pools/src/domain/validate-provider.ts`, `packages/model-pools/src/domain/validate-provider.test.ts`
- Modify: `packages/model-pools/src/index.ts`, `packages/model-pools/src/server/ports.ts`, `packages/model-pools/src/store/{schema.ts,migrations.ts,migrations.test.ts,rows.ts,parse-stored.ts,parse-stored.test.ts,pools-repository.ts}`, `packages/model-pools/src/fakes/repository.ts`, `packages/model-pools/src/testing/repository-contract.ts`

**Interfaces:** Produces the domain contracts and `PoolsRepository` additions above.

- [ ] **Step 1:** Failing tests in `validate-provider.test.ts`, one per "Provider validation" scenario plus Review Focus `X-Api-Key` header, empty `key` excluded (that is a command check). Assert issue paths exactly as the spec (`id`, `baseUrl`, `headers.Authorization`, `models.0.contextWindow`, `models.1.id`, `keyHeader`), plus "Anthropic base URL without the version segment is refused", "Trailing slash is dropped" (value stored as `https://gw.example.com/v1`), user info / query refused, header name `bad name` refused. Run `bun test packages/model-pools/src/domain/validate-provider.test.ts` → FAIL.
- [ ] **Step 2:** Implement `validateProvider` with Valibot-free pure checks (follow `validate-agent.ts` style and `issues.ts` helpers). Id pattern `/^[a-z0-9-]{1,64}$/`; secret header names compared lower-case; header names match the RFC 9110 token pattern; base URL parsed with `URL`, trailing `/` trimmed. → PASS.
- [ ] **Step 3:** Failing tests in `orchestrator-providers.test.ts`: `splitOrchestratorModelId("commandcode/deepseek/deepseek-v4-pro")` → `{provider:"commandcode", id:"deepseek/deepseek-v4-pro"}`, `"x"` → undefined; `decideAddOrchestratorModel` for `unknown-provider`, `unknown-model` (builtin and custom), `model-exists`; `decideRemoveProvider` → `provider-in-use` with `details.models: ["commandcode/gpt-6-sol"]`; `decideEditProvider` dropping a used model → same. → FAIL, implement, → PASS.
- [ ] **Step 4:** Migration `202612300000_pools_orchestrator_providers` with a test that the table exists after migrating. Repository contract tests: insert/list/find/save/remove provider, `provider-exists` on duplicate, JSON round trip of a custom provider. Implement in SQLite and in-memory repositories. Run `bun test packages/model-pools` → PASS.
- [ ] **Step 5:** Commit `feat(model-pools): orchestrator provider domain and registry store`.

---

## Task 2: Credential file store — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/config/src/index.ts`, `packages/model-pools/package.json`, `bun.lock`, `packages/model-pools/src/server/index.ts`, `packages/model-pools/src/fakes/index.ts`, `tests/repo/model-pools-entries.test.ts`
- Create: `packages/model-pools/src/adapters/credential-file.ts`, `packages/model-pools/src/adapters/credential-file.test.ts`, `packages/model-pools/src/fakes/credentials.ts`, `packages/model-pools/src/fakes/credentials.test.ts`

**Interfaces:** Produces `fileCredentialStore`, `inMemoryCredentialStore(initial?: Record<string,string>)`.

- [ ] **Step 1:** Export `AtomicFs`, `nodeAtomicFs` from `@livespec/config`; `bun add` is not needed (workspace dep: add `"@livespec/config": "workspace:*"` and run `bun install`).
- [ ] **Step 2:** Failing tests on a temp dir: "Key is stored privately" (`statSync(path).mode & 0o777` is `0o600`, content shape), "Key is cleared", "Malformed file is not overwritten" (write `{not json`, `modify` rejects, file unchanged), `list` returns `{providerId, type:"api_key"}` without keys, two concurrent `modify` for different ids both persist (Review Focus). → FAIL.
- [ ] **Step 3:** Implement with a promise-chain mutex; temp name `<path>.<random>.tmp`, `writeTemp(…, 0o600)`, `rename`, `syncDir`. Read parses with Valibot schema of the file format; parse failure throws `Error("orchestrator credentials file is malformed")` (no content in the message). → PASS.
- [ ] **Step 4:** In-memory fake with the same tests (shared table-driven test over both factories). → PASS.
- [ ] **Step 5:** Commit `feat(model-pools): orchestrator credential file store`.

---

## Task 3: Provider model catalog — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2 (added: both edit `server/index.ts` and `fakes/index.ts`)

**Files:**
- Create: `packages/model-pools/src/adapters/provider-catalog.ts`, `packages/model-pools/src/adapters/provider-catalog.test.ts`, `packages/model-pools/src/fakes/catalog.ts`
- Modify: `packages/model-pools/src/adapters/ports.ts`, `packages/model-pools/src/server/index.ts`, `packages/model-pools/src/fakes/index.ts`, `tests/repo/model-pools-entries.test.ts`

**Interfaces:** Consumes `OrchestratorProvider`. Produces `ProviderModelCatalog`, `httpProviderModelCatalog`, `scriptedProviderCatalog(answer)`.

- [ ] **Step 1:** Failing tests with `Bun.serve` on port 0: "Command Code models are filtered by wire" (records path and headers; asserts `authorization: Bearer k`, `anthropic-version: 2023-06-01`, ids `["claude-opus-5-5","local-1"]`), "Rejected key" (401 → `details.status` 401, message without the echoed body), "Endpoint that never answers" (`timeoutMs: 50`), "Unreachable endpoint" (closed port → `network`), "Endpoint answering garbage" (`{"data":5}` → `invalid-response`), "Keyless discovery sends no key", `x-api-key` placement, "Redirect is not followed" (302 to a second `Bun.serve`, which records no request). → FAIL.
- [ ] **Step 2:** Implement: URL `${baseUrl}/models` (stored trimmed); `redirect: "manual"`, any non-2xx including 3xx → `http-status`; `AbortSignal.timeout`; endpoint per wire `{openai-completions:"/chat/completions", openai-responses:"/responses", anthropic-messages:"/messages"}`; messages carry status and reason only. → PASS.
- [ ] **Step 3:** Scripted fake returning a fixed `Result`. Commit `feat(model-pools): provider model discovery over HTTP`.

---

## Task 4: Orchestrator pool service with providers and keys — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2, Task 3

**Files:**
- Create: `packages/model-pools/src/server/pools/orchestrator-providers.ts`, `packages/model-pools/src/server/orchestrator-providers.test.ts`, `packages/model-pools/src/adapters/pi-builtin.ts`, `packages/model-pools/src/fakes/usage.ts`, `packages/model-pools/src/fakes/builtin.ts`
- Modify: `packages/model-pools/src/server/pools/orchestrator-pool.ts`, `packages/model-pools/src/server/model-pools.ts`, `packages/model-pools/src/server/model-pools.test.ts`, `packages/model-pools/src/server/model-pools.e2e.test.ts`, `packages/model-pools/src/server/ports.ts`, `packages/model-pools/src/server/index.ts`, `packages/model-pools/src/fakes/index.ts`, `tests/repo/model-pools-entries.test.ts`

**Interfaces:** Consumes Tasks 1–3. Produces the `ModelPools` additions, `OrchestratorModelUsage`, `BuiltinCatalog`, `piBuiltinCatalog`, `staticModelUsage(map)`, `staticBuiltinCatalog(entries)`. Built-in "serves" uses the existing `deps.registry.lookup("provider/id")`.

- [ ] **Step 1:** Failing service tests (fakes for repo, credentials, catalog, usage, builtin; recording logger, tracer and bus): every scenario of "Orchestrator provider registry", "Providers in use", "Provider keys" except the file-level ones (Task 2), "Keys stay secret" (stringify listing, `logger.lines`, `tracer.spans` names and attributes; assert no `sk-SECRET-1`), "Discovery of an unknown provider", "Discovery without a key" (catalog fake records no call), "Built-in discovery uses the catalog", key-delete failure after removal logs a warning (Review Focus), a malformed key file makes `setProviderKey` and `listProviders` reject (fake store whose `read` throws), empty key → `invalid-provider` at `key`. → FAIL.
- [ ] **Step 2:** Implement provider commands under `serial`, spans `pools.<command>` with `provider.id`, `error.code` on refusal; `pools.changed { scope: "orchestrator" }` after store; `removeProvider` deletes the key after the row (failure → `logger.warn("orchestrator key delete failed", { providerId })`). → PASS.
- [ ] **Step 3:** Update the existing "orchestrator pool" tests in `model-pools.test.ts` to register providers; add "Unregistered provider is refused", "Custom provider model is added", "Undeclared custom model is refused", "Model used by a project is not removed", "Provider key command is traced", "Provider commands publish", "Discovery publishes nothing", and the modified "Refused orchestrator add publishes nothing". → FAIL; rework `orchestrator-pool.ts` with `decideAddOrchestratorModel` and the usage port → PASS.
- [ ] **Step 4:** `piBuiltinCatalog` over `getBuiltinProviders`/`getBuiltinModels` with a test that `providers()` includes `anthropic` and `models("anthropic")` includes `claude-opus-5`. Run `bun test packages/model-pools` → PASS. Commit `feat(model-pools): orchestrator providers and keys in the pool service`.

---

## Task 5: Orchestrator model source over pi-ai — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Hard
**Blocked by:** Task 4

**Files:**
- Create: `packages/model-pools/src/adapters/pi-providers.ts`, `packages/model-pools/src/adapters/pi-model-source.ts`, `packages/model-pools/src/adapters/pi-model-source.test.ts`
- Modify: `packages/model-pools/src/server/index.ts`, `packages/model-pools/package.json` (devDependency `@livespec/orchestrator` only if the test imports `isolatedAuthContext`; otherwise a local equal context in the test)

**Interfaces:** Consumes `ModelPools.listOrchestrator`, `findProvider`, `CredentialStore`. Produces `createOrchestratorModelSource`.

- [ ] **Step 1:** Failing tests over a real `createModelPools` with fakes and `inMemoryCredentialStore`, plus `Bun.serve` OpenAI-compatible and Anthropic-compatible endpoints that answer a minimal streamed completion and record request path and headers: every scenario of "Orchestrator model source"; "Malformed file fails the model check" with `fileCredentialStore` on `{not json`; "Built-in model gone from the catalog" (static registry without the entry); the check part of "Key never read back" (recording logger and tracer around `check`); "Environment key is ignored" sets `process.env.OPENAI_API_KEY` in the test and restores it; model id with `/` (Review Focus). → FAIL.
- [ ] **Step 2:** `piProviderOf`: builtin → the provider from `builtinProviders()` by id (cache the list); custom → `createProvider({ id, name, baseUrl: sdkBase, headers, models: models.map(m => ({ ...m, api: wire, provider: id, baseUrl, input:["text"], cost:{input:0,output:0,cacheRead:0,cacheWrite:0} })), api: lazyApiOf(wire), auth: { apiKey: { name: \`${name} API key\`, resolve } } })`; `sdkBase` is `baseUrl` without its final `/v1` on `anthropic-messages` (the SDK appends `/v1/messages`, verified by probe) and `baseUrl` otherwise; `resolve` reads only `credential?.key`; placement per design D5; auth `none` → `{ auth: { apiKey: "unused" } }` ignoring the credential. The test for "Anthropic wire with an x-api-key key header" asserts the path `/v1/messages` under a base `…/v1`, i.e. `{baseUrl}/messages`.
- [ ] **Step 3:** `createOrchestratorModelSource`: one `createModels({ credentials, authContext })`; `check` per design D5 order; sync with `setProvider`/`deleteProvider` against the ids it registered before. → PASS.
- [ ] **Step 4:** Commit `feat(model-pools): orchestrator model source over registered providers`.

---

## Task 6: Project orchestrator model guard — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/projects/src/server/guard.ts`, `packages/projects/src/server/deps.ts`, `packages/projects/src/server/project-service.ts`, `packages/projects/src/server/project-service.test.ts`, `packages/projects/src/domain/values.ts`, `packages/projects/src/index.ts`, `packages/projects/src/fakes/index.ts`
- Create: `packages/projects/src/fakes/model-guard.ts`

**Interfaces:** Produces `OrchestratorModelGuard`, `ProjectServiceDeps.modelGuard`, `ProjectErrorCode` + `model-not-in-pool`, `acceptingModelGuard()`, `poolModelGuard(ids)`.

- [ ] **Step 1:** Failing tests in `project-service.test.ts`, one per "Orchestrator model guard" scenario (guard fake accepting a set of model ids; bus fake asserting no event). → FAIL.
- [ ] **Step 2:** `guardModel(deps, ref)` called in `addProject` after `validateNewProject`, and in `changeSettings` after `guardPackSwitch` (same skip rules: missing project, stale version, unchanged value). Spans record `error.code`. → PASS. Run `bun test packages/projects` → PASS.
- [ ] **Step 3:** Commit `feat(projects): orchestrator model guard`.

---

## Task 7: Composition root wiring — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4, 7.5
**Difficulty:** Hard
**Blocked by:** Task 5, Task 6

**Files:**
- Modify: `apps/web/src/lib/server/composition/{wire.ts,wire-orchestrator.ts,compose.ts,tokens.ts}`, `apps/web/src/lib/features/projects/server/add-project.ts`, `apps/web/src/lib/features/settings/server/project-settings.service.ts`, `apps/web/src/lib/features/settings/domain/messages.ts`, `apps/web/src/lib/server/remote/domain-error.ts`, `tests/web/composition/{compose,wire-orchestrator,wire,requests,notifications,clone-wiring,reviews,orchestrator-adapters,units,units-adapters,project-settings,main-session-request,shaping-session-request}.test.ts`, `tests/web/support/sessions.ts`, `tests/web/settings/{delete-project,delete-project-data,project-settings.service}.test.ts`, `tests/web/projects/{support.ts,clone-http.test.ts,project-forge.test.ts}`, `tests/web/live/idle-stream.test.ts`, `tests/web/mcp-route.test.ts`, the add-project test under `tests/web/projects/`, `tests/repo/model-pools-entries.test.ts`, `tests/repo/model-pools-guard.test.ts` (dependency on `@livespec/config` allowed)

**Interfaces:** Consumes Tasks 4–6. Produces `OrchestratorCredentialsToken` (`CredentialStore`) and `OrchestratorModelSourceToken`.

- [ ] **Step 0:** Add `AppAdapters.orchestratorModelGuard`; in every wiring test above that adds projects with a ref outside a pool, pass `acceptingModelGuard()` (one line in each adapters object or shared support helper); run `bun test tests/web` → PASS before any behaviour change.
- [ ] **Step 1:** Failing tests: compose tests "Model pools service uses the app store and limits" (now registers `anthropic`), "Orchestrator keys live in the data directory", "Project and pool guard each other", "Data directory from before the orchestrator providers migration" (migrate a db with all migrations but the new one via the store migrator, insert the pool row, then compose); wire-orchestrator tests "App wiring before providers exist" (`not-in-pool`) and "App wiring uses the orchestrator pool" (keyless `local` ready, `anthropic` without key → `no-credential`); add-project test mapping `model-not-in-pool` to `model`; project settings service test mapping it to a message; a test that the model source's `model-unavailable` error equals `modelUnavailable(reason)` of `@livespec/orchestrator` for all three reasons. Compose tests that add projects (`compose.test.ts:588`, `:801`, `:1048`, `:1067`) first register a keyless provider and pool model. → FAIL.
- [ ] **Step 2:** Bind `OrchestratorCredentialsToken` by the Contracts rule (override, else `fileCredentialStore(path)`, else `inMemoryCredentialStore()` imported from `@livespec/model-pools/fakes`, as `wire.ts` already imports `InMemorySecretSource`); `compose.ts` always passes `join(config.dataDir, "orchestrator-credentials.json")`, extend `createModelPools` deps (usage over `r.resolve(ProjectsToken)` at call time: projects whose `settings.value.orchestratorModel.modelId` equals the id), pass `modelGuard` (`a.orchestratorModelGuard ??` a guard over `r.resolve(ModelPoolsToken).listOrchestrator()`) to the project service; bind `OrchestratorModelSourceToken` with `createOrchestratorModelSource({ pools, registry: a.modelRegistry ?? piModelRegistry(), credentials, authContext: isolatedAuthContext })` and use it in `runtimeHolder`. Map `model-not-in-pool` in `add-project.ts`, `project-settings.service.ts` / `messages.ts` and `domain-error.ts`. → PASS.
- [ ] **Step 3:** Run `bun test tests/web/composition tests/web/projects` → PASS. Commit `feat(web): wire orchestrator providers, keys and model source`.

---

## Task 8: Remote functions for providers — implements 8

**Covers:** 8.1, 8.2, 8.3
**Difficulty:** Normal
**Blocked by:** Task 7

**Files:**
- Create: `apps/web/src/lib/features/settings/schemas/orchestrator-provider.schema.ts`, `apps/web/src/lib/features/settings/server/orchestrator-providers.service.ts`, `apps/web/src/lib/features/settings/remote/orchestrator-providers.remote.ts`, `tests/web/settings/orchestrator-providers.service.test.ts`
- Modify: `tests/web/settings/schemas.test.ts`

**Interfaces:** Consumes `ModelPools` provider commands. Produces the remote functions of the Contracts table; `providerIssues(error): FormIssue[]` per design D9.

- [ ] **Step 1:** Failing schema tests (custom provider form with headers as a name/value list, `_key` non-empty, `modelId` non-empty) and service tests: "Key form never echoes the key" (service result and view do not contain `sk-SECRET-1`), "Saving a provider refreshes the list" (view after save), "Removing a used model through its form" (issue at `modelId` naming `p1`), "Discovery through the command" (returns `m-1`, no mutation call). → FAIL.
- [ ] **Step 2:** Implement schemas, the service (refusal → `FormIssue[]` mapping of design D9, view `{ providers, builtin }` in one `listProviders` call) and the remote file following `mcp.remote.ts` (forms re-set `getOrchestratorProviders()` and call `invalidIssues`). → PASS.
- [ ] **Step 3:** Commit `feat(web): orchestrator provider remote functions`.

---

## Task 9: Dev fixtures and journeys — implements 9

**Covers:** 9.1, 9.2, 9.3
**Difficulty:** Normal
**Blocked by:** Task 7

**Files:**
- Modify: `apps/web/src/lib/features/dev-fixture/server/{seed-projects.ts,settings-seed.ts,chat-seed-ports.ts,board-seed-ports.ts,usage-seed-ports.ts,fixture-reset.ts,models-fixture.ts,handles.ts}`, `apps/web/src/lib/features/dev-fixture/remote/fixture.remote.ts` (`seedOrchestratorModel`, `ensureProject`), `tests/web/dev-fixture/{fixture-modes,settings-seed}.test.ts`
- Create: `tests/web/dev-fixture/fixture-provider.test.ts`

**Interfaces:** Consumes `ModelPools.registerProvider`, `addOrchestratorModel`, `removeProvider`.

- [ ] **Step 1:** Failing test "Dev fixture projects use a pool model": after seeding, `listOrchestrator()` contains `fixture/m-1`, provider `fixture` is custom keyless, every seeded project has `pi-ai`/`fixture/m-1`, and the resolved model source answers `no-credential` for it. → FAIL.
- [ ] **Step 2:** A shared `ensureFixtureModel(pools)` registering `fixture` (`openai-completions`, `http://127.0.0.1:1`, auth `api-key`, no key, model `m-1` 128000/16384/false; no key keeps the dev chat on today's "orchestrator unavailable" path) and adding the pool model; seeds call it and use the ref. `seedOrchestratorModel(modelId)` registers the built-in provider when the fixture `ModelRegistry` knows `modelId` and pi-ai has that built-in provider, else a custom provider (auth `api-key`, no key) declaring the id. Reset removes projects, pool models, then providers. → PASS.
- [ ] **Step 3:** Run `bun test tests/web/dev-fixture` and `bun run test:journeys:replay` → PASS (cache unchanged; if a replay goes stale because seeded data changed, re-record locally with `bun run test:journeys --workers 1` and commit `.e2e/cache/`). Commit `chore(dev-fixture): seed orchestrator provider and pool model`.

---

## Task 10: Gate — implements 10

**Covers:** 10.1
**Difficulty:** Easy
**Blocked by:** Task 8, Task 9

**Files:** none (fixes go to the file that fails)

- [ ] **Step 1:** Run `bun run check` → all five steps pass. Fix any failure in the owning file and commit `fix: …`.

---

## Scenario → test

**orchestrator-providers**
- Built-in provider is registered → `packages/model-pools/src/server/orchestrator-providers.test.ts`
- Custom provider is registered → same
- Duplicate provider is refused → same
- Provider is edited → same
- Unknown provider is refused → same
- Invalid custom provider is refused → `packages/model-pools/src/domain/validate-provider.test.ts`
- Anthropic base URL without the version segment is refused → same
- Trailing slash is dropped → same (and `orchestrator-providers.test.ts` listing)
- Custom provider shadowing a built-in id is refused → same
- Unknown built-in provider is refused → same
- Invalid edit is refused → `orchestrator-providers.test.ts` (service, provider unchanged)
- Key header outside the Anthropic wire is refused → `validate-provider.test.ts`
- Used provider is not removed → `orchestrator-providers.test.ts`
- Unused provider is removed → same
- Dropping a used declared model is refused → same
- Key is stored privately → `packages/model-pools/src/adapters/credential-file.test.ts`
- Key is cleared → `orchestrator-providers.test.ts`
- Malformed file is not overwritten → `credential-file.test.ts` (file unchanged) and `orchestrator-providers.test.ts` (command rejects)
- Malformed file fails the model check → `packages/model-pools/src/adapters/pi-model-source.test.ts`
- Keyless provider takes no key → `orchestrator-providers.test.ts`
- Edit keeps the key → same
- Key never read back → same (listing, discovery) and `pi-model-source.test.ts` (check)
- Key never appears in a refusal → same (service with scripted 401 catalog) and `provider-catalog.test.ts` (message without body)
- Keyless provider needs no key → `orchestrator-providers.test.ts`
- Command Code models are filtered by wire → `packages/model-pools/src/adapters/provider-catalog.test.ts`
- Discovery without a key → `orchestrator-providers.test.ts`
- Rejected key → `provider-catalog.test.ts`
- Endpoint that never answers → same
- Unreachable endpoint → same
- Endpoint answering garbage → same
- Redirect is not followed → same
- Keyless discovery sends no key → same
- Discovery of an unknown provider → `orchestrator-providers.test.ts`
- Built-in discovery uses the catalog → same
- Custom provider with a stored key is ready → `pi-model-source.test.ts`
- Request goes to the custom base URL → same
- Anthropic wire with an x-api-key key header → same
- Keyless provider sends no stored key → same
- Environment key is ignored → same
- Model outside the pool → same
- Built-in model gone from the catalog → `pi-model-source.test.ts`
- Keyless provider is ready → same
- Edited provider applies at the next check → same
- Key form never echoes the key → `tests/web/settings/orchestrator-providers.service.test.ts`
- Saving a provider refreshes the list → same
- Removing a used model through its form → same
- Discovery through the command → same

**model-pools**
- Known model is added, Unknown model is refused, Unregistered provider is refused, Custom provider model is added, Undeclared custom model is refused, Duplicate model is refused, Removing an orchestrator model, Model used by a project is not removed → `packages/model-pools/src/server/model-pools.test.ts`
- Fake and SQLite repositories behave alike → `packages/model-pools/src/testing/repository-contract.ts` (via `store/pools-repository.test.ts`, `fakes/repository.test.ts`)
- Domain stays pure → `tests/repo/model-pools-guard.test.ts`
- Agent check is traced, Provider key command is traced → `model-pools.test.ts`
- Adding an agent publishes, Editing a model publishes, Scoring by the decider publishes, Cache loss report publishes, Orchestrator add and remove publish, Refused mutation publishes nothing, No-op publishes nothing, Failing bus does not fail the mutation, Agent check publishes whatever its outcome, Refused orchestrator add publishes nothing, Unchanged values still publish, Provider commands publish, Discovery publishes nothing → `model-pools.test.ts`

**project-settings**
- Project with a model outside the pool is refused, Project with a pool model is added, Malformed model is refused before the guard, Pack refusal wins over the model guard, Orchestrator model change to a pool model is stored, Orchestrator model change outside the pool is refused, Unchanged orchestrator model is not guarded, Version conflict wins over the model guard → `packages/projects/src/server/project-service.test.ts`

**orchestrator**
- Two projects with different models, Model and effort are configured, Turn limit, Removed project, Model change applies at the next wake → existing `packages/orchestrator` tests (unchanged)
- App wiring before providers exist, App wiring uses the orchestrator pool → `tests/web/composition/wire-orchestrator.test.ts`

**composition-root**
- Model pools service uses the app store and limits, Orchestrator keys live in the data directory, Project and pool guard each other → `tests/web/composition/compose.test.ts`
- Data directory from before the orchestrator providers migration → `tests/web/composition/compose.test.ts`
- Dev fixture projects use a pool model → `tests/web/dev-fixture/fixture-provider.test.ts`
- Every other scenario of "Composition root" → existing `tests/web/composition/*` tests (unchanged)

## Contract deviations during apply

- `pool_orchestrator_providers` migration name (internal): `202612190000_pools_orchestrator_providers` → `202612300000_pools_orchestrator_providers`. Reason: migrations of every module run in one global alphabetical order, so a new migration must sort after the latest existing one (`202612290000_reviews_create_tables`); the old name broke the "Data directory from before …" composition tests.
- `createOrchestratorModelSource` (internal): also exports its types `OrchestratorModelSourceDeps`, `OrchestratorModelSourceShape`, `ReadyOrchestratorModel` from `@livespec/model-pools/server`. Reason: the composition root types the token with them. Custom provider static headers are set on each pi model as well as the provider, because pi-ai 1.8.0 sends only model headers.
- `AppAdapters.orchestratorModelGuard` (internal): also threaded through the `composeApp` deps, the dev fixture adapters and `hooks.server.ts`, so tests and the dev server can override it; `@livespec/model-pools/server` re-exports pi-ai's `CredentialStore` type for the token. The model usage adapter names a project by its repository `owner/name`.
- Remote functions (internal detail): `providerIssues(error, keyField?)` maps `provider-not-found` to `providerId` on the key form and discovery; `discoverOrchestratorModels` reports a refusal with `error(400, message)`, as `chat.remote.ts` does for commands.
- Dev fixture (internal): `seedProjectsOn` takes the orchestrator model ref as a third argument.
- `AppAdapters` credentials (internal): production wiring no longer imports `@livespec/model-pools/fakes`; with neither `orchestratorCredentials` nor `orchestratorCredentialsPath` the key store fails to resolve ("the orchestrator credentials path is not set"). Tests pass `orchestratorCredentials: inMemoryCredentialStore()` (in `verifyFakes()`).
- `OrchestratorPoolReader` (internal): port in `adapters/ports.ts` replacing the adapter's import of `ModelPools`; also `providerNeedsKey`, `decideSetProviderKey`, `decideKindUnchanged`, `isPoolModelRef` in the domain.

## Context

- `@livespec/model-pools` holds the orchestrator pool as a flat list of `provider/id` strings checked against pi-ai's static catalog (`orchestrator-pool.ts`, `piModelRegistry`); there is no provider and no key.
- `@livespec/orchestrator` defines the `OrchestratorModelSource` port and `isolatedAuthContext`; the app wires `unavailableModelSource` (`wire-orchestrator.ts`), so every wake reports "orchestrator unavailable".
- `@livespec/projects` validates `orchestratorModel` only for shape; `add-project.ts` in the web app checks the pool, `changeSettings` does not. It already has one cross-context guard port (`WorkflowPackGuard`) called outside the settings unit.
- pi-ai 1.8.0: `createModels({ credentials, authContext })` with a `CredentialStore` (`read`, `list`, `modify`, `delete`), `MutableModels.setProvider/deleteProvider`, `createProvider({ id, name, baseUrl, headers, auth, models, api })`, built-in providers from `@earendil-works/pi-ai/providers/all`, lazy wire implementations `openAICompletionsApi`, `openAIResponsesApi`, `anthropicMessagesApi` from `@earendil-works/pi-ai/api/*.lazy`.
- The OpenAI wires send `apiKey` as `Authorization: Bearer` and refuse a request without a key or an `authorization` header; the Anthropic wire sends `apiKey` as `x-api-key`, or accepts an `authorization` header instead.
- Command Code lists models at `GET /provider/v1/models` as `{ data: [{ id, name, context_length, supported_endpoints }] }`, with `supported_endpoints` among `/chat/completions`, `/responses`, `/messages`.
- `@livespec/config` has an atomic file writer (`AtomicFs`, `nodeAtomicFs`) used for `config.toml` (mode `0600`), not exported.

## Goals / Non-Goals

**Goals:** see `brainstorm.md`; this document records how.

**Non-Goals:** screens, OAuth, worker pool changes, a key-test command separate from discovery, discovery at app start, model metadata other than what a request needs.

## Decisions

### D1. One aggregate: the orchestrator pool (providers + models)
Providers and orchestrator models stay in `model-pools`, in one serialised command path (`serial`) and one store. The two rules that join them ("a model needs its registered provider and a model it serves"; "a provider or a provider model that pool models use cannot be removed") are decided by pure functions in `domain/orchestrator-providers.ts` over values loaded by the service. Alternatives (new package, inside `orchestrator`) split the invariant; see `brainstorm.md`.

### D2. Provider shape (discriminated union)
```
OrchestratorProvider =
  | { kind: "builtin", id, name }                         // id is a pi-ai built-in provider id
  | { kind: "custom", id, name, wire, baseUrl, headers, auth, keyHeader, models }
wire      = "openai-completions" | "openai-responses" | "anthropic-messages"
auth      = "api-key" | "none"
keyHeader = "authorization" | "x-api-key"   // x-api-key allowed only on anthropic-messages
models    = { id, name, contextWindow, maxTokens, reasoning }[]
```
- Provider id: lower-case letters, digits and `-`, 1–64 characters, never containing `/`; a custom id MUST NOT be a pi-ai built-in provider id (it would shadow it in `Models`).
- `headers` are non-secret; names `authorization` and `x-api-key` (any case) are refused so a key can only go through the credential store; names must be HTTP tokens.
- `baseUrl` is the API base shared by every wire (`/models`, `/chat/completions`, `/responses`, `/messages`), stored without trailing `/`, with no user info, query or fragment. pi-ai's Anthropic wire (Anthropic SDK) posts to `{root}/v1/messages` (verified with a probe), so an `anthropic-messages` base URL must end with `/v1` and the pi model gets it with `/v1` removed; Command Code (`…/provider/v1`) and Anthropic (`https://api.anthropic.com/v1`) both fit.
- `keyHeader` exists because Anthropic-compatible gateways differ (Anthropic: `x-api-key`; Command Code: `Authorization: Bearer`). On the OpenAI wires it is always `authorization`.
- Model `contextWindow` and `maxTokens` are required positive integers and `reasoning` a boolean: pi-ai needs them per request and there is no safe default (business-rule rule D1 of `ddd-standards`). Discovery pre-fills what the endpoint reports (`id`, `name`, `contextWindow` from `context_length`); the caller supplies the rest.
- An orchestrator model id stays `provider/id`; the provider part is the text before the first `/`, so model ids that contain `/` (`deepseek/deepseek-v4-pro`) work.
- Stored as one row per provider in `pool_orchestrator_providers (id text primary key, data text not null)` with JSON data, migration `202612190000_pools_orchestrator_providers` in set `pools`. No data migration (no release shipped).

### D3. Commands and their checks
`registerProvider`, `editProvider` (everything but id and kind), `removeProvider`, `addOrchestratorModel`, `removeOrchestratorModel`, `setProviderKey`, `clearProviderKey`, `discoverProviderModels`. Domain decisions:
- add model: provider not registered → `unknown-provider`; provider does not serve the id (built-in: pi catalog; custom: declared models) → `unknown-model`; already listed → `model-exists`.
- remove provider: pool models on it → `provider-in-use` with `details.models`.
- edit provider: dropping a declared model that the pool lists → `provider-in-use` with `details.models`.
- remove model: projects use it → `model-in-use` with `details.projects` (from the usage port, D6). Removing an absent model stays a no-op success.
- invalid input → `invalid-provider` with issues per field path, nothing stored.
`removeOrchestratorModel` now returns `Async<void, "model-in-use">`.

### D4. Keys: pi-ai `CredentialStore` over a livespec-owned file
- `fileCredentialStore(path)` in `model-pools/src/adapters/credential-file.ts` implements pi-ai's `CredentialStore`. File `<data dir>/orchestrator-credentials.json`, JSON `{ "version": 1, "credentials": { "<providerId>": { "type": "api_key", "key": "…" } } }`, written atomically with mode `0600` through `@livespec/config`'s `AtomicFs` (newly exported, DRY with `config.toml`). Writes are serialised in-process; one app process owns the data dir, so no cross-process lock.
- An unreadable or malformed file is an infrastructure failure (rejects, `ModelsError` code `auth` in pi-ai) for every reader: commands, `listProviders`, discovery and `check` reject instead of answering `not-set` or `no-credential`; it is never rewritten silently.
- A custom provider with auth `none` takes no key (`invalid-provider` at `key`); editing a provider keeps its key, and the `none` auth never resolves the stored key, so a leftover key is never sent.
- Keys are passed only to `setProviderKey`; the read model exposes `keyState: "set" | "not-set" | "not-needed"`. Spans carry only `provider.id`; error messages and log lines never contain the key or a request header value. Remote form field is `_key` so SvelteKit never echoes it back on validation failure.
- Removing a provider deletes its key after the provider row is removed (after commit; a leftover key is harmless and is overwritten or deleted on the next register/remove).

### D5. Model source assembled in the composition root
`createOrchestratorModelSource({ pools, registry, credentials, authContext })` lives in `model-pools/src/adapters/pi-model-source.ts` and returns a structural `{ models(), check(ref) }` matching `OrchestratorModelSource`, so `model-pools` does not depend on `@livespec/orchestrator`; it builds the same `model-unavailable` error (`orchestrator model unavailable: <reason>`, `details.reason`), and a composition test compares it with the orchestrator's `modelUnavailable`; the app passes `isolatedAuthContext` from `@livespec/orchestrator`. One `MutableModels` is created once. `check(ref)`:
1. `ref.agentId !== "pi-ai"` or `ref.modelId` not in the pool → `not-in-pool`;
2. provider not registered, or no longer serves the model (built-in: `registry.lookup("provider/id")` is undefined after a pi-ai upgrade; custom: not declared) → `unknown-provider`;
3. sync the provider into `Models` (`setProvider` from the current registry; `deleteProvider` for ids no longer registered) so the harness never sees a stale copy;
4. custom `auth: "none"` → ready; otherwise `models.checkAuth(providerId)` undefined → `no-credential`; else ready `{ provider, modelId: id }`.
Custom providers are built with `createProvider` and the lazy wire API; `auth.apiKey.resolve` returns `{ auth: { apiKey } }`, or `{ auth: { headers: { authorization: "Bearer <key>" } } }` for `keyHeader: "authorization"` on the Anthropic wire, or a placeholder key `"unused"` for `auth: "none"` (the OpenAI client needs one; a local server ignores it). It never reads `ctx.env`.

### D6. Cross-context consistency through two ports
- `projects` gains `OrchestratorModelGuard { check(ref): Async<void, "model-not-in-pool"> }`, called outside the settings unit (like `WorkflowPackGuard`) by `add` and by `changeSettings` when the patch changes `orchestratorModel` to a different value; a stale version skips the guard so the unit reports `settings-conflict`.
- `model-pools` gains `OrchestratorModelUsage { projectsUsing(modelId): Promise<readonly { id: string; name: string }[]> }`.
- The composition root implements both over the other service and resolves the other service lazily at call time, so `ProjectsToken` and `ModelPoolsToken` form no resolution cycle.
- `projectsUsing` matches the model id only: the guard admits only `pi-ai` refs, so the agent id is always `pi-ai`.
- `add-project.ts` maps `model-not-in-pool` to its `model` field (its own pool lookup stays as the early, friendly check); the project settings service and `domain-error.ts` map it to a message for settings changes.
- `wireApp` binds the real guard unless `AppAdapters.orchestratorModelGuard` overrides it; wiring tests that are not about the pool pass an accepting guard from `@livespec/projects/fakes`, and `compose` tests seed a real provider and pool model.
- Shape validation runs before the guard; when both guards refuse one patch, the pack refusal wins (it is asked first).
- Both are reads before a write in another store unit, so a concurrent remove and settings change can race. Proportion (30-platform §7): the race is narrow, a single-user app, and the read side repairs it: a wake reports `not-in-pool` in the chat. No outbox.

### D7. Discovery
Unregistered provider → `provider-not-found`. `ProviderModelCatalog` port, HTTP adapter with an injected `fetch` and a 10 s timeout: `GET {baseUrl}/models` with `redirect: "manual"` (a 3xx is `http-status`, so a key never follows a cross-origin redirect) and the key header (none for `auth: "none"`; `anthropic-version: 2023-06-01` added on the Anthropic wire). Parses `data[]` items with a string `id`; keeps items whose `supported_endpoints` contains the wire's endpoint (`/chat/completions`, `/responses`, `/messages`) or that have no `supported_endpoints`. Failures: `no-credential` (api-key provider without a key), `discovery-failed` with `details.reason` `http-status` (with the status), `network`, `timeout` or `invalid-response`. Built-in providers answer from pi's catalog without network. Discovery stores nothing and publishes nothing; it is the way to test a key. Error messages and details carry the status and reason, never the response body or a request header, so a body echoing the key cannot leak.

### D8. Events, tracing, reads
- Provider commands and key commands publish `pools.changed` with `scope: "orchestrator"` and no model id (payload unchanged, no contract change); model commands keep `modelId`.
- Spans `pools.register-provider`, `pools.edit-provider`, `pools.remove-provider`, `pools.set-provider-key`, `pools.clear-provider-key`, `pools.discover-provider-models` with attribute `provider.id`; refused commands record `error.code`.
- `listProviders()` returns providers with `keyState` and the pool models per provider; `builtinProviderChoices()` lists pi-ai built-in providers (id, name) for the picker.
- "Does a built-in provider serve `id`" stays the existing `ModelRegistry.lookup("provider/id")` seam (pi's catalog in production, the static registry in tests and fixtures). A small `BuiltinCatalog` port gives only what the registry cannot: the built-in provider list and a provider's models for discovery.

### D9. Remote functions
`apps/web/src/lib/features/settings/remote/orchestrator-providers.remote.ts`: `getOrchestratorProviders` (query: providers, key states, pool models, built-in choices), forms `saveOrchestratorProvider` (register or edit), `removeOrchestratorProvider`, `setOrchestratorProviderKey` (`_key`), `clearOrchestratorProviderKey`, `addOrchestratorPoolModel`, `removeOrchestratorPoolModel`, and command `discoverOrchestratorModels`. Valibot schemas in `features/settings/schemas/orchestrator-provider.schema.ts`; thin service mapping in `features/settings/server/orchestrator-providers.service.ts`; every mutation re-sets the query. Refusal mapping: validation issues at their paths; `provider-exists`, `provider-not-found`, `provider-in-use` at `id`; `unknown-provider`, `unknown-model`, `model-exists`, `model-in-use` at `modelId`; `no-credential`, `discovery-failed` form-level; messages name the models or projects. `projects.remote.ts`' `getOrchestratorModels` is unchanged.

## Risks / Trade-offs

- [Key file readable by other local users if the data dir is shared] → mode `0600` on every write, same as `config.toml`.
- [A pi-ai upgrade drops a built-in model in the pool] → `check` answers `unknown-provider`; the chat reports it; the user swaps the model.
- [Guard race between remove-model and a settings change] → narrow, repaired on read (D6).
- [Placeholder key `"unused"` reaches a keyless server] → only for `auth: "none"`, which the user chose for a local endpoint.
- [Header values shown to the browser] → secret header names refused; documented as non-secret.

## Migration Plan

New migration in set `pools`; no data conversion. Pool models left from earlier dev data without a registered provider answer `unknown-provider` at `check` and can be removed or have their provider registered. Dev fixtures seed custom provider `fixture` (`openai-completions`, `http://127.0.0.1:1`, auth `api-key`, no key) and the pool model `fixture/m-1`; their projects use `pi-ai`/`fixture/m-1`, so a wake still answers `no-credential` and the dev chat and journeys keep today's "orchestrator unavailable" behaviour. The journeys' `seedOrchestratorModel` registers the provider of the given model first. Rollback: revert the change; the new table is ignored by older code.

## Open Questions

None.

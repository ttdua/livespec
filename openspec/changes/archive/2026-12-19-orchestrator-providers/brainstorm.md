## Design Summary

### Intent

The orchestrator runs on pi-durable inside the app and must be separate from the pi that pi-acp starts. Today an orchestrator model works only when pi-ai's static catalog knows it and a provider key happens to be in the environment. This change gives the orchestrator its own provider registry and API keys owned by livespec, so it can run on providers pi-ai does not know (Command Code, any OpenAI- or Anthropic-compatible endpoint, a local endpoint) and never takes anything from `~/.pi` or provider environment variables. It unblocks real use of the orchestrator (#44) and the provider screens (#58).

### Goals

- Register orchestrator providers: a pi-ai built-in provider, or a custom provider on one wire (`openai-completions`, `openai-responses`, `anthropic-messages`) with a base URL, optional headers and its models (declared by hand or discovered on demand from `GET {baseUrl}/models`).
- A custom provider declares whether it needs an API key (`api-key`) or none (`none`, for local endpoints).
- Store API keys in a livespec-owned secret file in the data directory; a read for the browser reports a key only as set or not set; a key never appears in a log line or a span.
- Orchestrator pool models reference a registered provider; adding a model is checked against the registry, not pi-ai's static catalog.
- The real `OrchestratorModelSource` replaces `unavailableModelSource` in the composition root.
- Pool consistency with projects: a project's orchestrator model (on add and on settings change) must be in the orchestrator pool; a pool model that projects use cannot be removed; a provider that pool models use cannot be removed.
- Service and remote functions only.

### Non-goals

- OAuth or subscription logins.
- Any read of `~/.pi` or provider environment variables.
- Worker pool and ACP agents.
- Screens (owned by `ui-settings-pools` #58).
- Model discovery on app start, and a separate "test key" command (discovery with the stored key is the test).
- Migrating existing pool data: no release has shipped, so existing data needs no compatibility path.

### Anti-goals

- A key reaching the browser, a log line or a span: that would be a failure even if the orchestrator works.
- A project left pointing at a model that is no longer in the pool because of a pool edit.

### Constraints

- pi-ai 1.8.0 seams are used as they are (`createModels` with a `CredentialStore`, `createProvider`), no patches.
- Every `Models` the orchestrator gets is built with `isolatedAuthContext`.
- The rules in `docs/design/workbench/30-platform.md`: secrets reported as set or not set; app events after commit; command atomicity (§7) proportion.

### Living specs touched

- `model-pools` / "Orchestrator pool": **altered**. Adding a model is no longer checked against pi's model registry; an unregistered provider is refused with `unknown-provider`, a model the registered provider does not know with `unknown-model`. Removing a model used by a project is refused instead of always removing it.
- `model-pools` / "Traced pool commands" and "Pool change events": **extended** with the provider and credential commands.
- `orchestrator` / "Orchestrator model and effort": the scenario "App wiring before providers exist" is **replaced** by the real source.
- `project-settings` / "Adding a project" and "Changing project settings": **extended** with an orchestrator model guard, like the existing pack switch guard.
- `orchestrator` / "Isolated from the machine's pi": unchanged and relied on.

## Alternatives Considered

### Alternative A: Registry in `model-pools`
- **Approach**: providers and orchestrator models form one orchestrator pool in `model-pools`; credentials sit behind a store port; the model source is built in the composition root.
- **Pros**: "a model needs a registered provider" and "a used provider cannot be removed" stay inside one aggregate; no new package.
- **Cons**: `model-pools` gains a pi-ai provider adapter and an HTTP discovery adapter.
- **Chosen** (see Agreed Approach).

### Alternative B: New package `@livespec/orchestrator-providers`
- **Approach**: a separate package owns providers, credentials and the model source; `model-pools` checks models through a port.
- **Pros**: secrets and HTTP isolated from pool logic.
- **Cons**: the invariant between provider and model is split across two packages and checked through a port, so it can drift; one more package, migration set and DI token.
- **Why not chosen**: splits one invariant across two aggregates.

### Alternative C: Registry in `@livespec/orchestrator`
- **Approach**: the orchestrator package manages providers and keys; `model-pools` checks through a port.
- **Pros**: everything that touches the pi-ai runtime in one place.
- **Cons**: the runtime and chat package would also own app settings, while the screens (#58) group providers with the pools.
- **Why not chosen**: wrong boundary for the settings and the same split invariant as B.

## Agreed Approach

Alternative A. The provider registry and the orchestrator models are one orchestrator pool in `model-pools`, because the rule "a model needs its registered provider, and a used provider stays" belongs to one aggregate. Consistency with projects, which live in another bounded context, goes through ports in both directions (the same shape as the existing workflow pack guard), wired in the composition root, so neither package imports the other. Keys live behind a credential store whose file adapter is livespec-owned. The orchestrator's model source is assembled in the composition root from the pool and the credentials, and reads the registry at each check, so no copy of the provider list can go stale.

## Key Decisions

- Two provider kinds: `builtin` (a pi-ai built-in provider by id) and `custom` (wire, base URL, optional headers, models).
- A custom provider's auth is `api-key` or `none`; `none` makes a model ready without a stored key. A built-in provider always needs a stored key.
- Custom provider models come from manual declaration or on-demand discovery; discovery keeps only models whose advertised endpoints match the provider's wire, and runs with the stored key, which is how a key is tested.
- Removing an orchestrator pool model that a project uses is refused, naming the projects; removing a provider that pool models use is refused, naming the models.
- Adding a project or changing its orchestrator model to a model outside the orchestrator pool is refused.
- No compatibility path for existing pool data; dev fixtures are updated to seed valid providers and models.
- A key is never returned, logged or traced; the browser sees only whether it is set.

## Open Questions

None.

## Why

An orchestrator model works today only when pi-ai's static catalog knows it and a provider key happens to be in the environment, while the orchestrator must take nothing from the machine's pi or environment. The app therefore wires a model source that answers `no-credential` for every project. Giving the orchestrator its own provider registry and livespec-owned API keys makes the orchestrator usable, including on providers pi-ai does not know (Command Code, OpenAI- or Anthropic-compatible and local endpoints).

## What Changes

- New orchestrator provider registry in `@livespec/model-pools`: `builtin` providers (a pi-ai built-in provider) and `custom` providers (wire `openai-completions`, `openai-responses` or `anthropic-messages`, base URL, optional non-secret headers, key placement, auth `api-key` or `none`, and declared models).
- On-demand model discovery for a custom provider from `GET {baseUrl}/models`, filtered by the provider's wire; it uses the stored key and returns candidates without storing them.
- API keys in `<data dir>/orchestrator-credentials.json` (mode `0600`) behind pi-ai's `CredentialStore`; reads for the browser report `set`, `not-set` or `not-needed`; a key never appears in a log line or a span.
- The orchestrator model source over the registry, the keys and an isolated auth context, wired in the composition root in place of `unavailableModelSource`.
- Remote functions for providers and keys under `apps/web/src/lib/features/settings/remote/`; no screens.
- Dev fixtures seed a registered provider without a key and a pool model, and their projects use it, so the dev chat keeps reporting the orchestrator as unavailable.

**Orchestrator pool: adding a model**
- From: refused with `unknown-model` when pi's static model registry does not know `provider/id`.
- To: refused with `unknown-provider` when `provider` is not registered, and with `unknown-model` when the registered provider does not know `id` (built-in: pi's catalog; custom: its declared models).
- Reason: the pool must reach providers outside pi-ai's catalog.
- Impact: breaking for callers that added models without a provider; no release has shipped, so no data migration.

**Orchestrator pool: removing a model**
- From: removing a model always removes it from the pool.
- To: refused with `model-in-use` naming the projects whose orchestrator model it is.
- Reason: a project must never point at a model outside the pool.
- Impact: `removeOrchestratorModel` now returns a result; the dev fixture removes projects first.

**Project orchestrator model**
- From: any well-formed `ModelRef` is accepted when a project is added or its settings change.
- To: when an orchestrator model guard is bound, a model outside the orchestrator pool is refused with `model-not-in-pool`.
- Reason: same invariant from the project side.
- Impact: the composition root binds the guard; dev seeds use a pool model.

**App wiring of the orchestrator model source**
- From: a source that answers `no-credential` for every model.
- To: the orchestrator pool's model source.
- Reason: makes the orchestrator usable.
- Impact: projects whose provider has a stored key (or needs none) get a running orchestrator. The `orchestrator` scenario "App wiring before providers exist" now expects `not-in-pool` instead of `no-credential`.

## Capabilities

### New Capabilities
- `orchestrator-providers`: the provider registry, provider validation, keys and their secrecy, model discovery, the orchestrator model source and the provider remote functions.

### Modified Capabilities
- `model-pools`: the orchestrator pool checks models against the provider registry and refuses removing a model in use; traced commands and pool change events cover the provider and key commands.
- `project-settings`: an orchestrator model guard refuses a project orchestrator model outside the pool.
- `orchestrator`: the app wires the real model source instead of the always-unavailable one.
- `composition-root`: the model pools service is built with the provider registry, the credential file and the model usage adapter, and the model source and model guard are wired.

## Impact

- Packages: `@livespec/model-pools` (domain, store migration, server, adapters, fakes), `@livespec/projects` (guard port), `@livespec/config` (exports its atomic file writer), `@livespec/orchestrator` (no code change beyond the removed default wiring use).
- Web app: composition root (`wire.ts`, `wire-orchestrator.ts`, `compose.ts`), new remote functions and schemas under `features/settings/`, dev fixture seeds and reset, `tests/web` composition tests.
- Data: new table `pool_orchestrator_providers` (migration set `pools`); new secret file `<data dir>/orchestrator-credentials.json`.
- No new external dependency; pi-ai 1.8.0 is used as is.

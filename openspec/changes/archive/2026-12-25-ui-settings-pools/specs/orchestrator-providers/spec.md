## MODIFIED Requirements

### Requirement: Orchestrator provider remote functions
The web application SHALL expose orchestrator providers only through remote functions in `apps/web/src/lib/features/settings/remote/orchestrator-providers.remote.ts`: one `query` `getOrchestratorProviders()` returning the providers with their key states and pool models and the pi-ai built-in providers that can be registered; `form`s to save (register or edit) and remove a provider, set and clear its key, and add and remove an orchestrator pool model; and a `command` to discover a provider's models. Every argument MUST have a Valibot schema; the key MUST be a form field named `_key` so a refused submission never sends it back; every mutation SHALL re-set `getOrchestratorProviders()`; a refused command SHALL be returned as form issues: validation issues at their field paths, `provider-exists` and `provider-in-use` at `id`, `unknown-provider`, `unknown-model`, `model-exists` and `model-in-use` at `modelId`, each naming the models or projects in its message when the refusal carries them. A form refused with `provider-not-found` SHALL instead return the result `{ gone }` with the message, so that the refreshed query arrives in the same response. A refused discovery SHALL be answered with status 400 and its message, because a `command` returns no form issues.

#### Scenario: Key form never echoes the key
- **WHEN** `setOrchestratorProviderKey` is submitted with `_key` `sk-SECRET-1` for an unregistered provider
- **THEN** the form result is `gone` with "This provider no longer exists." and holds no field value `sk-SECRET-1`, and `getOrchestratorProviders()` contains no `sk-SECRET-1`

#### Scenario: Saving a provider refreshes the list
- **WHEN** `saveOrchestratorProvider` registers custom provider `commandcode`
- **THEN** the next `getOrchestratorProviders()` value lists `commandcode` with key state `not-set`

#### Scenario: Removing a used model through its form
- **WHEN** `removeOrchestratorPoolModel` is submitted for a model project `p1` uses
- **THEN** the form result carries an issue at `modelId` naming `p1`, and `getOrchestratorProviders()` still lists the model

#### Scenario: Discovery through the command
- **WHEN** `discoverOrchestratorModels` is called for a provider whose endpoint lists `m-1`
- **THEN** it returns the candidate `m-1` and `getOrchestratorProviders()` is unchanged

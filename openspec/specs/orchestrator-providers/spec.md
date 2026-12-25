# orchestrator-providers Specification

## Purpose

Defines the orchestrator's own provider registry and API keys, isolated from the machine's pi: built-in and custom providers with their validation, keys stored in a livespec-owned file and never shown or logged, on-demand model discovery, the orchestrator model source built over one isolated pi-ai `Models`, and the remote functions that expose providers to the web app.

## Requirements

### Requirement: Orchestrator provider registry
The model pools service SHALL hold a registry of orchestrator providers, each with an id, a name and a kind. A `builtin` provider SHALL name a pi-ai built-in provider by its id. A `custom` provider SHALL have a wire (`openai-completions`, `openai-responses` or `anthropic-messages`), a base URL, non-secret headers, an auth mode (`api-key` or `none`), a key header (`authorization`, or `x-api-key` on the `anthropic-messages` wire only) and its declared models, each with an id, a name, a context window, a maximum output token count and a reasoning flag. Registering an id that exists MUST be refused with `provider-exists`. Editing SHALL change every field except the id and the kind; editing or removing an unknown provider MUST be refused with `provider-not-found`.

#### Scenario: Built-in provider is registered
- **WHEN** provider `anthropic` of kind `builtin` with name `Anthropic` is registered
- **THEN** listing providers returns `anthropic`, kind `builtin`, name `Anthropic`, key state `not-set` and no pool model

#### Scenario: Custom provider is registered
- **WHEN** provider `commandcode` of kind `custom` is registered with wire `openai-completions`, base URL `https://api.commandcode.ai/provider/v1`, auth `api-key` and model `gpt-6-sol` (context window 1050000, max tokens 128000, reasoning true)
- **THEN** listing providers returns `commandcode` with those values and key state `not-set`

#### Scenario: Duplicate provider is refused
- **WHEN** provider `commandcode` is registered twice
- **THEN** the second result is an error with code `provider-exists` and the registry is unchanged

#### Scenario: Provider is edited
- **WHEN** provider `commandcode` is edited to base URL `https://gw.example.com/v1` and name `Gateway`
- **THEN** listing providers returns `commandcode` with that base URL and name, and the same kind

#### Scenario: Unknown provider is refused
- **WHEN** provider `nothing` is edited or removed and it is not registered
- **THEN** the result is an error with code `provider-not-found`

### Requirement: Provider validation
A provider MUST be refused with `invalid-provider` and issues naming each bad field, storing nothing, when:
- its id is not 1 to 64 lower-case letters, digits or `-`;
- a `builtin` id is not a pi-ai built-in provider, or a `custom` id is one;
- its name is empty;
- a `custom` base URL is not an absolute `http` or `https` URL, carries user info, a query or a fragment, or, on the `anthropic-messages` wire, does not end with `/v1`;
- a header name is `authorization` or `x-api-key` in any case, is not an HTTP token, or a header value is empty;
- the key header is `x-api-key` on a wire other than `anthropic-messages`;
- a declared model id or name is empty, a model id is declared twice, its context window or maximum output token count is not a positive integer, or its reasoning flag is not a boolean.

Editing a provider MUST be validated the same way. A valid base URL SHALL be stored without trailing `/`. The base URL is the API base of every wire: discovery reads `{baseUrl}/models` and requests go to `{baseUrl}/chat/completions`, `{baseUrl}/responses` or `{baseUrl}/messages`.

#### Scenario: Invalid custom provider is refused
- **WHEN** a custom provider is registered with id `Command Code`, base URL `api.example.com`, header `Authorization: Bearer x` and a model whose context window is 0
- **THEN** the result is an error with code `invalid-provider` whose issues include the paths `id`, `baseUrl`, `headers.Authorization` and `models.0.contextWindow`, and no provider is stored

#### Scenario: Custom provider shadowing a built-in id is refused
- **WHEN** a custom provider with id `openai` is registered
- **THEN** the result is an error with code `invalid-provider` whose issues include the path `id`

#### Scenario: Unknown built-in provider is refused
- **WHEN** a built-in provider with id `acme` is registered and pi-ai has no built-in provider `acme`
- **THEN** the result is an error with code `invalid-provider` whose issues include the path `id`

#### Scenario: Invalid edit is refused
- **WHEN** provider `commandcode` is edited to declare model `gpt-6-sol` twice
- **THEN** the result is an error with code `invalid-provider` whose issues include the path `models.1.id`, and the provider is unchanged

#### Scenario: Anthropic base URL without the version segment is refused
- **WHEN** a custom provider on wire `anthropic-messages` is registered with base URL `https://gw.example.com`
- **THEN** the result is an error with code `invalid-provider` whose issues include the path `baseUrl`

#### Scenario: Trailing slash is dropped
- **WHEN** a custom provider is registered with base URL `https://gw.example.com/v1/`
- **THEN** listing providers returns base URL `https://gw.example.com/v1`

#### Scenario: Key header outside the Anthropic wire is refused
- **WHEN** a custom provider on wire `openai-responses` is registered with key header `x-api-key`
- **THEN** the result is an error with code `invalid-provider` whose issues include the path `keyHeader`

### Requirement: Providers in use
Removing a provider that orchestrator pool models use MUST be refused with `provider-in-use` naming those models in `details.models`. Editing a custom provider so that it no longer declares a model the pool lists MUST be refused with `provider-in-use` naming those models. A refused command MUST change nothing.

#### Scenario: Used provider is not removed
- **WHEN** the pool lists `commandcode/gpt-6-sol` and provider `commandcode` is removed
- **THEN** the result is an error with code `provider-in-use` whose `details.models` is `["commandcode/gpt-6-sol"]`, and the provider is still listed

#### Scenario: Unused provider is removed
- **WHEN** provider `commandcode` has no pool model and a stored key, and it is removed
- **THEN** listing providers no longer returns it and the credential file holds no key for `commandcode`

#### Scenario: Dropping a used declared model is refused
- **WHEN** the pool lists `commandcode/gpt-6-sol` and `commandcode` is edited to declare only `gpt-6-luna`
- **THEN** the result is an error with code `provider-in-use` whose `details.models` is `["commandcode/gpt-6-sol"]`, and the provider keeps its models

### Requirement: Provider keys
Setting a provider key SHALL store it as an `api_key` credential for that provider id in `<data dir>/orchestrator-credentials.json`, written atomically with file mode `0600`; clearing SHALL delete it. Setting or clearing a key of an unregistered provider MUST be refused with `provider-not-found`, an empty key with `invalid-provider` at path `key`, and setting a key of a custom provider with auth `none` with `invalid-provider` at path `key`. Editing a provider MUST keep its stored key. The store SHALL implement pi-ai's `CredentialStore`. An unreadable or malformed file MUST make every command, listing, discovery and model check that reads it fail as an infrastructure error, never answering `not-set` or `no-credential` from it, and MUST NOT be overwritten.

#### Scenario: Key is stored privately
- **WHEN** a key is set for provider `commandcode`
- **THEN** `orchestrator-credentials.json` exists with mode `0600` and holds an `api_key` credential for `commandcode` with that key

#### Scenario: Key is cleared
- **WHEN** a key is set and then cleared for provider `commandcode`
- **THEN** reading the credential of `commandcode` from the store answers none and its key state is `not-set`

#### Scenario: Malformed file is not overwritten
- **WHEN** `orchestrator-credentials.json` contains `{not json` and a key is set
- **THEN** the command fails with an infrastructure error and the file still contains `{not json`

#### Scenario: Malformed file fails the model check
- **WHEN** `orchestrator-credentials.json` contains `{not json` and a pool model of a provider with auth `api-key` is checked
- **THEN** the check rejects with an infrastructure error instead of answering `no-credential`

#### Scenario: Keyless provider takes no key
- **WHEN** a key is set for custom provider `local` with auth `none`
- **THEN** the result is an error with code `invalid-provider` whose issues include the path `key`, and no key is stored

#### Scenario: Edit keeps the key
- **WHEN** provider `commandcode` has a stored key and its base URL is edited
- **THEN** its key state is still `set`

### Requirement: Keys stay secret
A read of providers SHALL report each provider's key only as a key state: `set` or `not-set` for a provider that needs a key, and `not-needed` for a custom provider with auth `none`. No read result, log line, span name or span attribute of any provider, key or model command or check MUST contain a stored or submitted key.

#### Scenario: Key never read back
- **WHEN** key `sk-SECRET-1` is set for `commandcode`, providers are listed, a model is checked and discovery runs, with a recording logger and tracer
- **THEN** the listing reports key state `set`, and neither the listing, nor any recorded log line, nor any span name or attribute contains `sk-SECRET-1`

#### Scenario: Key never appears in a refusal
- **WHEN** with a recording logger and tracer, key `sk-SECRET-1` is set for unregistered provider `nothing`, and discovery of `commandcode` with stored key `sk-SECRET-1` gets status 401 with a body echoing `sk-SECRET-1`
- **THEN** both results are errors whose message and details do not contain `sk-SECRET-1`, and no recorded log line, span name or span attribute contains it

#### Scenario: Keyless provider needs no key
- **WHEN** a custom provider `local` with auth `none` is listed
- **THEN** its key state is `not-needed`

### Requirement: Model discovery
Discovering the models of a provider SHALL return candidate models without storing anything or publishing an event. Discovering an unregistered provider MUST be refused with `provider-not-found`. For a `custom` provider it MUST request `GET {baseUrl}/models` with the provider's headers, `anthropic-version: 2023-06-01` on the `anthropic-messages` wire and, for auth `api-key`, the stored key in its key header (`Authorization: Bearer <key>` or `x-api-key: <key>`; none for auth `none`), within a 10 s timeout and without following redirects; it SHALL return each item of `data` with a string `id` whose `supported_endpoints` contains the wire's endpoint (`/chat/completions`, `/responses` or `/messages`) or which lists no endpoints, with its `name` and its `context_length` as context window when present. For a `builtin` provider it SHALL return pi-ai's catalog for that provider without a request. Failures MUST be refused with `no-credential` (auth `api-key` and no stored key) or `discovery-failed` with `details.reason` `http-status` (and `details.status`; a redirect counts as its status), `network`, `timeout` or `invalid-response`; a failure's message and details MUST NOT contain the response body.

#### Scenario: Command Code models are filtered by wire
- **WHEN** provider `commandcode` on wire `anthropic-messages` with key header `authorization` and a stored key is discovered, and the scripted endpoint lists `claude-opus-5-5` with `["/messages"]`, `gpt-6-sol` with `["/chat/completions","/responses"]` and `local-1` with no endpoints
- **THEN** the request went to `https://api.commandcode.ai/provider/v1/models` with headers `Authorization: Bearer <key>` and `anthropic-version: 2023-06-01`, and the result lists `claude-opus-5-5` and `local-1` only

#### Scenario: Discovery without a key
- **WHEN** provider `commandcode` with auth `api-key` and no stored key is discovered
- **THEN** the result is an error with code `no-credential` and no request was sent

#### Scenario: Rejected key
- **WHEN** the endpoint answers status 401
- **THEN** the result is an error with code `discovery-failed`, `details.reason` `http-status` and `details.status` 401

#### Scenario: Endpoint that never answers
- **WHEN** the endpoint does not answer within the timeout
- **THEN** the result is an error with code `discovery-failed` and `details.reason` `timeout`

#### Scenario: Redirect is not followed
- **WHEN** the endpoint answers status 302 to another origin
- **THEN** the result is an error with code `discovery-failed`, `details.reason` `http-status` and `details.status` 302, and the other origin received no request

#### Scenario: Unreachable endpoint
- **WHEN** nothing listens at the provider's base URL
- **THEN** the result is an error with code `discovery-failed` and `details.reason` `network`

#### Scenario: Endpoint answering garbage
- **WHEN** the endpoint answers status 200 with body `{"data": 5}`
- **THEN** the result is an error with code `discovery-failed` and `details.reason` `invalid-response`

#### Scenario: Keyless discovery sends no key
- **WHEN** custom provider `local` with auth `none` is discovered
- **THEN** the request carries no `authorization` and no `x-api-key` header

#### Scenario: Discovery of an unknown provider
- **WHEN** provider `nothing` is discovered and it is not registered
- **THEN** the result is an error with code `provider-not-found`

#### Scenario: Built-in discovery uses the catalog
- **WHEN** built-in provider `anthropic` is discovered
- **THEN** the result lists pi-ai's built-in `anthropic` models and no request was sent

### Requirement: Orchestrator model source
The model pools package SHALL provide a model source with the shape of the orchestrator's `OrchestratorModelSource`, built from the model pools service, the credential store and a given auth context. Its `models()` SHALL return one app-wide pi-ai `Models` built with that credential store and auth context. Its `check(ref)` SHALL answer:
- `not-in-pool` when the agent id is not `pi-ai` or the model is not in the orchestrator pool;
- `unknown-provider` when the model's provider is not registered or no longer serves the model (a built-in provider whose pi-ai catalog lost the id, a custom provider that no longer declares it);
- `no-credential` when the provider needs a key and none is stored;
- otherwise ready with the provider id and the model id without the provider prefix.

Before answering ready, `check` MUST register the provider's current definition in `Models` and remove providers that are no longer registered, so a request uses the current base URL, headers and key. Requests for a custom provider SHALL go to its base URL with its headers and its key in its key header; a provider with auth `none` SHALL send no stored key.

#### Scenario: Custom provider with a stored key is ready
- **WHEN** custom provider `commandcode` (wire `openai-completions`) has a stored key, the pool lists `commandcode/gpt-6-sol`, and `pi-ai`/`commandcode/gpt-6-sol` is checked
- **THEN** the answer is ready with provider `commandcode` and model id `gpt-6-sol`

#### Scenario: Request goes to the custom base URL
- **WHEN** that model is ready and a completion is run through `models()` against a scripted HTTP endpoint at the provider's base URL
- **THEN** the endpoint received one `POST {baseUrl}/chat/completions` with header `Authorization: Bearer <key>` and the configured headers

#### Scenario: Anthropic wire with an x-api-key key header
- **WHEN** custom provider `gw` on wire `anthropic-messages` with key header `x-api-key` and stored key `k1` serves ready pool model `gw/m-1`, and a completion is run against a scripted endpoint at its base URL
- **THEN** the endpoint received `POST {baseUrl}/messages` with header `x-api-key: k1` and no `authorization` header

#### Scenario: Keyless provider sends no stored key
- **WHEN** custom provider `local` (wire `openai-completions`) had auth `api-key` with stored key `k1`, is edited to auth `none`, and a completion is run for its pool model
- **THEN** the request carries no header containing `k1`

#### Scenario: Environment key is ignored
- **WHEN** `OPENAI_API_KEY` is set in the process environment, built-in provider `openai` is registered without a stored key, the pool lists `openai/gpt-6-sol`, and it is checked with the isolated auth context
- **THEN** the answer is `model-unavailable` with reason `no-credential`

#### Scenario: Model outside the pool
- **WHEN** `pi-ai`/`commandcode/other` is checked and the pool does not list it
- **THEN** the answer is `model-unavailable` with reason `not-in-pool`

#### Scenario: Built-in model gone from the catalog
- **WHEN** built-in provider `anthropic` is registered, the pool lists `anthropic/claude-opus-5`, and the model registry no longer knows it
- **THEN** checking `pi-ai`/`anthropic/claude-opus-5` answers `model-unavailable` with reason `unknown-provider`

#### Scenario: Keyless provider is ready
- **WHEN** custom provider `local` with auth `none` serves pool model `local/qwen` and it is checked
- **THEN** the answer is ready with provider `local` and model id `qwen`

#### Scenario: Edited provider applies at the next check
- **WHEN** a model of `commandcode` was checked, then `commandcode`'s base URL is edited, then the model is checked again and a completion is run
- **THEN** the request goes to the new base URL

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

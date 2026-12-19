## MODIFIED Requirements

### Requirement: Orchestrator pool
The orchestrator pool SHALL hold models reachable through a registered orchestrator provider (the `orchestrator-providers` capability), each identified by `provider/id`, where `provider` is the text before the first `/` and `id` the rest, with optional notes. Adding a model MUST be refused with `unknown-provider` when `provider` is not registered, with `unknown-model` when the registered provider does not serve `id` (a built-in provider: pi's model registry knows `provider/id`; a custom provider: it declares `id`), and with `model-exists` when it is already in the pool. Every orchestrator model SHALL be exposed as a `ModelRef` with the reserved agent id `pi-ai` and model id `provider/id`. Removing a model SHALL remove it from the pool only; removing a model that projects use as their orchestrator model MUST be refused with `model-in-use` naming those projects in `details.projects`, and removing a model that is not in the pool SHALL succeed and change nothing.

#### Scenario: Known model is added
- **WHEN** built-in provider `anthropic` is registered, `anthropic/claude-opus-5` is added to the orchestrator pool with notes `default` and the registry knows it
- **THEN** listing the orchestrator pool returns it with agent id `pi-ai`, model id `anthropic/claude-opus-5` and notes `default`

#### Scenario: Unknown model is refused
- **WHEN** built-in provider `anthropic` is registered and `anthropic/nothing-1` is added, and the registry does not know it
- **THEN** the result is an error with code `unknown-model` and the pool is unchanged

#### Scenario: Unregistered provider is refused
- **WHEN** `acme/nothing-1` is added and no provider `acme` is registered
- **THEN** the result is an error with code `unknown-provider` and the pool is unchanged

#### Scenario: Custom provider model is added
- **WHEN** custom provider `commandcode` declares `deepseek/deepseek-v4-pro`, and `commandcode/deepseek/deepseek-v4-pro` is added
- **THEN** listing the orchestrator pool returns it with agent id `pi-ai` and model id `commandcode/deepseek/deepseek-v4-pro`

#### Scenario: Undeclared custom model is refused
- **WHEN** custom provider `commandcode` does not declare `gpt-9`, and `commandcode/gpt-9` is added
- **THEN** the result is an error with code `unknown-model`

#### Scenario: Duplicate model is refused
- **WHEN** `anthropic/claude-opus-5` is added twice
- **THEN** the second result is an error with code `model-exists`

#### Scenario: Removing an orchestrator model
- **WHEN** `anthropic/claude-opus-5` is in the orchestrator pool, no project uses it, a worker model `pi`/`anthropic/claude-opus-5` exists, and the orchestrator model is removed
- **THEN** the orchestrator pool no longer lists it and the worker model is unchanged

#### Scenario: Model used by a project is not removed
- **WHEN** project `p1` uses `pi-ai`/`anthropic/claude-opus-5` and that model is removed from the orchestrator pool
- **THEN** the result is an error with code `model-in-use` whose `details.projects` names `p1`, and the pool still lists the model

### Requirement: Model pools package
The workspace SHALL provide `@livespec/model-pools` with pure domain modules that import neither Kysely, `@agentclientprotocol/sdk` nor pi-ai, a SQLite store under the module migration set `pools`, a model pools service, a slot ledger, the orchestrator provider adapters (pi-ai credential file store, HTTP provider model catalog, orchestrator model source), and a `fakes` entry with an in-memory repository, a scripted agent probe, a static model registry, an in-memory credential store, a scripted provider model catalog and a static model usage adapter. The in-memory and SQLite repositories MUST pass the same repository contract tests.

#### Scenario: Fake and SQLite repositories behave alike
- **WHEN** the repository contract suite runs against the in-memory repository and against the SQLite repository on a test store
- **THEN** both pass every test of the suite

#### Scenario: Domain stays pure
- **WHEN** the repository tests scan `packages/model-pools/src/domain`
- **THEN** no module there imports `kysely`, `@agentclientprotocol/sdk` or `@earendil-works/pi-ai`

### Requirement: Traced pool commands
Each command of the model pools service (`register-provider`, `edit-provider`, `remove-provider`, `set-provider-key`, `clear-provider-key`, `discover-provider-models`, `add-orchestrator-model`, `remove-orchestrator-model`, `add-agent`, `edit-agent`, `check-agent`, `edit-model`, `apply-scoring`, `report-cache-loss`) SHALL run inside a span of the injected `Tracer` named `pools.<command>`, with the agent id as attribute `agent.id` and the provider id as attribute `provider.id` when known. A refused command MUST record its error code as attribute `error.code`.

#### Scenario: Agent check is traced
- **WHEN** agent `pi` is checked with a recording tracer
- **THEN** the tracer recorded one span `pools.check-agent` with attribute `agent.id` equal to `pi`

#### Scenario: Provider key command is traced
- **WHEN** a key is set for provider `commandcode` with a recording tracer
- **THEN** the tracer recorded one span `pools.set-provider-key` with attribute `provider.id` equal to `commandcode`

### Requirement: Pool change events
Every successful pool mutation SHALL publish exactly one app event `pools.changed` on the injected `EventBus` after the change is stored (an edit that stores unchanged values counts as stored). The payload SHALL be `scope: "orchestrator"` with `modelId` for `add-orchestrator-model` and `remove-orchestrator-model`; `scope: "orchestrator"` without `modelId` for `register-provider`, `edit-provider`, `remove-provider`, `set-provider-key` and `clear-provider-key`; `scope: "worker"` with `agentId` for `add-agent`, `edit-agent` and `check-agent`; and `scope: "worker"` with `agentId` and `modelId` for `edit-model`, `apply-scoring` and `report-cache-loss`. A refused command, a removal of a model that is not in the pool, a check of an agent that no longer exists and a provider model discovery MUST publish nothing. A bus or handler failure MUST be logged and MUST NOT change the command's result.

#### Scenario: Adding an agent publishes
- **WHEN** agent `pi` is added successfully
- **THEN** the bus received one `pools.changed` with scope `worker` and agent id `pi`

#### Scenario: Editing a model publishes
- **WHEN** a model of agent `pi` is edited successfully
- **THEN** the bus received one `pools.changed` with scope `worker`, agent id `pi` and that model id

#### Scenario: Scoring by the decider publishes
- **WHEN** `applyScoring` succeeds for a model
- **THEN** the bus received one `pools.changed` with scope `worker`, its agent id and model id

#### Scenario: Cache loss report publishes
- **WHEN** `reportCacheLoss` succeeds for a model
- **THEN** the bus received one `pools.changed` with scope `worker`, its agent id and model id

#### Scenario: Orchestrator add and remove publish
- **WHEN** a known model of a registered provider is added to the orchestrator pool and then removed
- **THEN** the bus received two `pools.changed` with scope `orchestrator` and that model id

#### Scenario: Refused mutation publishes nothing
- **WHEN** a duplicate agent is added, an unknown model is edited, or an invalid agent is added
- **THEN** the result is an error and the bus received no event

#### Scenario: No-op publishes nothing
- **WHEN** a model that is not in the orchestrator pool is removed
- **THEN** the bus received no event

#### Scenario: Failing bus does not fail the mutation
- **WHEN** the bus rejects the publish after a successful `applyScoring`
- **THEN** the result is still ok, the model is saved and one warning is logged

#### Scenario: Agent check publishes whatever its outcome
- **WHEN** agent `pi` is checked and the probe succeeds, and again when the probe fails
- **THEN** the bus received one `pools.changed` with scope `worker` and agent id `pi` for each check, because the result is stored in both cases

#### Scenario: Refused orchestrator add publishes nothing
- **WHEN** an unknown model, a model of an unregistered provider or an already listed model is added to the orchestrator pool, or a model used by a project is removed
- **THEN** the result is an error with code `unknown-model`, `unknown-provider`, `model-exists` or `model-in-use` and the bus received no event

#### Scenario: Unchanged values still publish
- **WHEN** a model is edited successfully with a patch that leaves every value as it was
- **THEN** the bus received one `pools.changed`, because the edit is stored

#### Scenario: Provider commands publish
- **WHEN** provider `commandcode` is registered, its key is set and cleared, it is edited and then removed
- **THEN** the bus received five `pools.changed` with scope `orchestrator` and no model id

#### Scenario: Discovery publishes nothing
- **WHEN** the models of provider `commandcode` are discovered successfully
- **THEN** the bus received no event

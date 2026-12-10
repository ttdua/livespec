## ADDED Requirements

### Requirement: Pool change events
Every successful pool mutation SHALL publish exactly one app event `pools.changed` on the injected `EventBus` after the change is stored (an edit that stores unchanged values counts as stored). The payload SHALL be `scope: "orchestrator"` with `modelId` for `add-orchestrator-model` and `remove-orchestrator-model`; `scope: "worker"` with `agentId` for `add-agent`, `edit-agent` and `check-agent`; and `scope: "worker"` with `agentId` and `modelId` for `edit-model`, `apply-scoring` and `report-cache-loss`. A refused command, a removal of a model that is not in the pool and a check of an agent that no longer exists MUST publish nothing. A bus or handler failure MUST be logged and MUST NOT change the command's result.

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
- **WHEN** a known model is added to the orchestrator pool and then removed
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
- **WHEN** an unknown model or an already listed model is added to the orchestrator pool
- **THEN** the result is an error with code `unknown-model` or `model-exists` and the bus received no event

#### Scenario: Unchanged values still publish
- **WHEN** a model is edited successfully with a patch that leaves every value as it was
- **THEN** the bus received one `pools.changed`, because the edit is stored

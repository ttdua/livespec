# model-pools Specification

## Purpose

Defines `@livespec/model-pools`, the two pools the workbench chooses models from:
- The orchestrator pool holds pi-ai models, checked against pi's model registry.
- The worker pool holds ACP agents, with the models and thinking levels discovered by a start check.

It also covers each model's tier, scores, cost, `effort-change-breaks-cache` trait (seeded from pi's registry) and enabled flag, the source precedence of their edits, the slot limits per agent, per model and per app, and the eligible candidates offered to the deciders.

## Requirements

### Requirement: Model pools package
The workspace SHALL provide `@livespec/model-pools` with pure domain modules that import neither Kysely, `@agentclientprotocol/sdk` nor pi-ai, a SQLite store under the module migration set `pools`, a model pools service, a slot ledger, the orchestrator provider adapters (pi-ai credential file store, HTTP provider model catalog, orchestrator model source), and a `fakes` entry with an in-memory repository, a scripted agent probe, a static model registry, an in-memory credential store, a scripted provider model catalog and a static model usage adapter. The in-memory and SQLite repositories MUST pass the same repository contract tests.

#### Scenario: Fake and SQLite repositories behave alike
- **WHEN** the repository contract suite runs against the in-memory repository and against the SQLite repository on a test store
- **THEN** both pass every test of the suite

#### Scenario: Domain stays pure
- **WHEN** the repository tests scan `packages/model-pools/src/domain`
- **THEN** no module there imports `kysely`, `@agentclientprotocol/sdk` or `@earendil-works/pi-ai`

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

### Requirement: Worker agents
The worker pool SHALL hold ACP agents, each with an id, a command, arguments, a skill delivery method (`flag`, `project-dir` or `inline`), a session limit and an enabled flag. Command, arguments, delivery method, limit and enabled flag SHALL be editable. An edit that changes the command or the arguments SHALL clear the stored check result, because it was the result of another command; any other edit MUST keep it. An existing id MUST be refused with `agent-exists`.

#### Scenario: Duplicate agent is refused
- **WHEN** agent `pi` is added twice
- **THEN** the second result is an error with code `agent-exists`

#### Scenario: Agent is edited
- **WHEN** agent `pi` is edited to limit 4 and arguments `--verbose`, then disabled
- **THEN** listing agents returns `pi` with limit 4, arguments `--verbose`, disabled, and none of its models is a candidate

#### Scenario: New command clears the check
- **WHEN** agent `pi`, whose last check succeeded and which has an enabled, tiered model, is edited to another command or other arguments
- **THEN** listing agents returns `pi` without a check result, and its model is not a candidate until a later check succeeds

#### Scenario: Other edits keep the check
- **WHEN** agent `pi`, whose last check succeeded, is edited to limit 4 with the same command and arguments
- **THEN** listing agents returns `pi` with that check result

### Requirement: Worker agent validation
An agent id MUST pass `parseId("agent", …)` and MUST NOT be `pi-ai`; the command MUST be a non-empty string; the session limit MUST be an integer of at least 1. An invalid agent MUST be refused with `invalid-agent` and issues naming each bad field, and nothing is stored.

#### Scenario: Agent is added
- **WHEN** agent `pi` is added with command `pi-acp`, no arguments, delivery `flag` and limit 6
- **THEN** listing agents returns `pi` with those values, enabled, and no start check yet

#### Scenario: Reserved id is refused
- **WHEN** an agent with id `pi-ai` is added
- **THEN** the result is an error with code `invalid-agent` whose issues include the path `id`

#### Scenario: Invalid fields are refused
- **WHEN** an agent is added with command `""`, delivery `copy` and limit 0
- **THEN** the result is an error with code `invalid-agent` whose issues include the paths `command`, `skillDelivery` and `sessionLimit`, and no agent is stored

### Requirement: Agent start check and model discovery
Checking an agent SHALL start its command with its arguments, send `initialize` (protocol version 1, no client capabilities), open one `session/new` in an empty temporary directory and read the `model`-category option. For each model value it MUST select it with `session/set_config_option` and record the `thought_level`-category values (none if absent). It MUST then close the session if the agent advertises `session/close`, and stop the process.

#### Scenario: Models are discovered from a fake ACP agent
- **WHEN** the fake ACP agent advertises models `anthropic/claude-opus-5` and `openai/gpt-6` with thought levels `off`, `low` and `high` for the first and `low` and `medium` for the second, and agent `pi` running it is checked
- **THEN** the check is `ok`, and the worker pool holds both models under agent `pi` with those thinking levels

#### Scenario: Probe session is closed
- **WHEN** the fake ACP agent advertises `session/close` and is checked
- **THEN** it received `session/close` for the probe session before its process was stopped

### Requirement: Check outcome
The whole check MUST finish within its timeout; on timeout the agent process MUST be killed. The timeout SHALL count from the start of the check, process start-up included, and its deadline SHALL be armed through the `Timers` port, the runtime's timers unless the probe is given others. Its result (`ok`, or the failure code `start-failed`, `timeout` or `protocol-error` with a message) and its time SHALL be stored on the agent. A check that fails MUST leave the agent's models unchanged. A check whose agent got another command or other arguments while it ran MUST store nothing and publish nothing.

#### Scenario: Command that cannot start
- **WHEN** an agent whose command does not exist is checked
- **THEN** the stored check result is `start-failed` with a message naming the command

#### Scenario: Agent that never answers
- **WHEN** the fake ACP agent never answers `initialize`, and the check deadline expires after the fake agent has recorded its process id
- **THEN** the stored check result is `timeout`, and the process id the fake agent recorded is no longer alive

#### Scenario: Agent that hangs after the session is opened
- **WHEN** the fake ACP agent answers `initialize` and `session/new` but never answers `session/set_config_option`, and the check deadline expires after the fake agent has recorded its process id and the `session/set_config_option` request
- **THEN** the stored check result is `timeout`, and the process id the fake agent recorded is no longer alive

#### Scenario: Agent without a model option
- **WHEN** the fake ACP agent's `session/new` response has no option of category `model`
- **THEN** the stored check result is `protocol-error` with a message stating that no model option was advertised

#### Scenario: Check of a replaced command is dropped
- **WHEN** agent `pi` is edited to another command while a check of its old command runs, and that check then succeeds
- **THEN** listing agents returns `pi` without a check result, its models are unchanged and the check published no `pools.changed`

### Requirement: Rediscovery keeps edits
When a check succeeds, newly advertised models SHALL be added disabled, with no tier, no scores and a seeded cache trait and cost. Models still advertised MUST keep every stored attribute except their thinking levels, which are replaced; rediscovery MUST NOT re-seed their trait or cost. Models no longer advertised MUST stay listed in the worker pool, marked unavailable, keeping every attribute, and a model advertised again MUST become available.

#### Scenario: New model starts disabled
- **WHEN** a check discovers model `openai/gpt-6` for the first time
- **THEN** the model is disabled, available, without tier or scores

#### Scenario: Missing model is kept as unavailable
- **WHEN** model `openai/gpt-6` was enabled with tier `deep`, and the next check no longer advertises it
- **THEN** the model is still stored, unavailable, enabled, with tier `deep`

#### Scenario: Rediscovery does not re-seed
- **WHEN** a model's cost was edited by the user and its trait was seeded, and a later check advertises it again
- **THEN** its cost and trait are unchanged

#### Scenario: Returning model becomes available
- **WHEN** an unavailable model is advertised again by a later check
- **THEN** it is available and keeps its tier, scores and enabled flag

### Requirement: Per-model attributes
Each worker model SHALL hold a tier (one of `MODEL_TIERS`, or none), a score from 0 to 1 for each of the 14 capability tags and 4 operating traits, a non-negative cost per million tokens (input, output, cache read, cache write; each optional), the trait `effort-change-breaks-cache` (true, false or unset), an optional session limit (an integer of at least 1), an enabled flag, an available flag and its thinking levels.

#### Scenario: Discovered model defaults
- **WHEN** model `local/qwen`, unknown to the registry, is read after its first discovery with levels `low` and `high`
- **THEN** it has no tier, no scores, an empty cost, an unset trait, no limit, enabled false, available true, and thinking levels `low` and `high`

### Requirement: User edits of a model
A user edit of a model MUST be validated and refused with `invalid-model` and issues naming each bad field. A user edit of tier, scores or trait MUST record the source `user`; tier and scores record `decider` or `user`, the trait `seed`, `decider`, `measured` or `user`.

#### Scenario: User edits a model
- **WHEN** the user sets tier `deep`, the `backend` score to 0.9 and limit 3 on `pi`/`openai/gpt-6`
- **THEN** the model has tier `deep`, `backend` 0.9, limit 3, and tier source `user`

#### Scenario: Out-of-range score is refused
- **WHEN** the user sets the `frontend` score to 1.2
- **THEN** the result is an error with code `invalid-model` whose issues include the path `scores.frontend`, and the model is unchanged

#### Scenario: Unknown model
- **WHEN** a model that is not in the worker pool is edited
- **THEN** the result is an error with code `model-not-found`

### Requirement: Offered efforts
The offered efforts of a model SHALL be its thinking levels whose names are efforts (`low`, `medium`, `high`, `xhigh`, `max`), in that order; other level names MUST be left out.

#### Scenario: Levels are mapped to efforts
- **WHEN** a model's thinking levels are `off`, `minimal`, `high`, `low` and `xhigh`
- **THEN** its offered efforts are `low`, `high`, `xhigh`

### Requirement: Cache trait seeding from pi's registry
On discovery, the trait `effort-change-breaks-cache` SHALL be seeded from pi's model registry, looked up by the model id as `provider/id`:
- false when `compat.supportsMidConvoEffort` is true;
- true when it is not true and the provider is `anthropic`, `openai`, `openai-codex`, `google`, `google-vertex` or `github-copilot`;
- unset otherwise, and for a model the registry does not know.

A seeded value MUST record the source `seed`. Cost SHALL be seeded when the registry knows the model.

#### Scenario: Model that keeps the cache
- **WHEN** a model is discovered whose registry entry has `compat.supportsMidConvoEffort: true`
- **THEN** its trait is false with source `seed`

#### Scenario: Known-losing provider without the flag
- **WHEN** model `anthropic/claude-sonnet-5` is discovered and its registry entry has no `supportsMidConvoEffort`
- **THEN** its trait is true with source `seed`

#### Scenario: Model outside the registry
- **WHEN** model `local/qwen` is discovered and the registry does not know it
- **THEN** its trait is unset and its cost is empty

#### Scenario: Seed against pi's real catalog
- **WHEN** the trait is seeded with the real pi-ai 1.8.0 registry for `anthropic/claude-opus-5` (its entry has `supportsMidConvoEffort: true`) and for `google/gemini-4-neon` (its entry has no `supportsMidConvoEffort`)
- **THEN** the first is false and the second is true

### Requirement: Trait and score sources
Applying a decider scoring SHALL set the tier, the scores and, when the scoring carries it, the trait, recording the source `decider`. It MUST NOT change a tier, scores or trait whose source is `user`. Reporting a cache loss after an effort change MUST set the trait to true with the source `measured`, whatever its source. A seed MUST NOT replace a trait whose source is not `seed`.

#### Scenario: Decider scoring fills an unscored model
- **WHEN** a scoring with tier `broad`, every score and `effortChangeBreaksCache: false` is applied to an unscored model
- **THEN** the model has tier `broad`, those scores, trait false, and source `decider` for tier, scores and trait

#### Scenario: User value wins over the decider
- **WHEN** the user set tier `deep`, and a later scoring says `broad`
- **THEN** the tier stays `deep` with source `user`

#### Scenario: Seed does not replace a decided trait
- **WHEN** the seed rule is applied to a model whose trait is false with source `decider`, and the registry entry would seed true
- **THEN** the trait stays false with source `decider`

#### Scenario: Measured loss flags the model
- **WHEN** a cache loss is reported for a model whose trait is false with source `user`
- **THEN** the trait is true with source `measured`

### Requirement: Slot limits
Acquiring a slot SHALL be refused with `no-free-slot` naming the first full limit, checked in this order: the agent's limit (`agent`), the model's limit if set (`model`), `shapingSessions` for role `shaping` (`shaping`), `totalSessions` (`total`). The purpose is `work` or `user-wake`; `user-wake` MAY use one slot above `totalSessions` and bypasses no other limit. Both app limits MUST be read from the app settings at each acquire.

#### Scenario: Agent limit is enforced
- **WHEN** agent `claude-code` has limit 2 and two sessions hold its slots
- **THEN** a third acquire for that agent is refused with `no-free-slot` naming `agent`

#### Scenario: Model limit is enforced
- **WHEN** model `pi`/`openai/sol-6.2` has limit 3, agent `pi` limit 6, and three sessions hold slots on that model
- **THEN** a fourth acquire on that model is refused with `no-free-slot` naming `model`, while an acquire on another `pi` model succeeds

#### Scenario: Release frees the slot
- **WHEN** a slot of a full agent is released
- **THEN** the next acquire for that agent succeeds

#### Scenario: Total limit
- **WHEN** `totalSessions` is 2, two sessions hold slots, and one more `work` slot is requested
- **THEN** it is refused naming `total`

#### Scenario: User-wake reserve
- **WHEN** `totalSessions` is 2 and two sessions hold slots
- **THEN** a `user-wake` request succeeds, and a further `user-wake` request is refused naming `total`

#### Scenario: First full limit is named
- **WHEN** agent `pi` has limit 1 and `totalSessions` is 1, and one `pi` session holds a slot
- **THEN** another `pi` acquire is refused naming `agent`

#### Scenario: Shaping limit
- **WHEN** `shapingSessions` is 1 and one shaping session holds a slot
- **THEN** another `shaping` acquire is refused naming `shaping`, while a `main` acquire succeeds

### Requirement: Slot ledger
The slot ledger SHALL hold at most one slot per session id, each with its model and role. Acquiring again for a held session id MUST return the held slot, and releasing MUST be idempotent. Role `orchestrator` MUST be refused with `invalid-role`, because orchestrator sessions run in the app and take no worker slot.

#### Scenario: Acquire is idempotent per session
- **WHEN** the same session id acquires twice
- **THEN** both results are `ok` and only one slot is held

#### Scenario: Orchestrator role is refused
- **WHEN** a slot is acquired with role `orchestrator`
- **THEN** the result is an error with code `invalid-role` and no slot is held

### Requirement: Candidates for a decision
Listing candidates for a role SHALL return, as `ModelCandidate` values (model, tier, scores, the source of the scores when the model has one, blended cost per million tokens), the worker models whose agent is enabled and whose last check succeeded, which are enabled, available and have a tier, whose tier is `frontier` only when frontier is allowed, and for which a `work` acquire with that role would succeed. Listing MUST NOT hold a slot. The blended cost MUST be `(3 × input + output) / 4` and absent when either price is missing.

#### Scenario: Ineligible models are left out
- **WHEN** the pool has an enabled tiered model, a disabled model, an untiered model, an unavailable model, and a `frontier` model, and frontier is not allowed
- **THEN** only the enabled tiered model is listed

#### Scenario: Full agent hides its models
- **WHEN** an agent's slots are all held
- **THEN** none of its models is listed

#### Scenario: Full shaping limit hides shaping candidates only
- **WHEN** `shapingSessions` is 1 and one shaping session holds a slot
- **THEN** listing for role `shaping` returns no candidate, and listing for role `main` returns the eligible models

#### Scenario: Blended cost
- **WHEN** a listed model costs input 3 and output 15 per million tokens
- **THEN** its candidate has `costPerMTokens` 6

#### Scenario: Score source is listed
- **WHEN** one listed model's scores were edited by the user and another's were applied from a decider scoring, and a third has no scores
- **THEN** their candidates carry score source `user`, `decider` and none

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

### Requirement: Eligible models regardless of slots
The model pools SHALL list, for a role and the frontier setting, the models that meet every condition of "Candidates for a decision" except the free slot, as `ModelCandidate` values in the same order. Both lists MUST come from one rule, so the models of "Candidates for a decision" are always part of this one. For role `orchestrator` the list SHALL be empty.

#### Scenario: Busy model is still eligible
- **WHEN** the only slot of model `deep-1` is held and both lists are read for role `implementer`
- **THEN** the candidates leave `deep-1` out and the eligible models hold it

#### Scenario: Disabled model is in neither list
- **WHEN** a model is disabled, or its agent's last check failed
- **THEN** neither list holds it

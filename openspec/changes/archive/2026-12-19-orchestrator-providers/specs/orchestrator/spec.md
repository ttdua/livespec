## MODIFIED Requirements

### Requirement: Orchestrator model and effort
The harness SHALL take its models from the `OrchestratorModelSource` port, and each wake SHALL check the project's `orchestratorModel` through it and run the conversation with that model, thinking level `low` and at most 20 tool rounds per run. The port SHALL answer a ready model or `model-unavailable` with a reason `not-in-pool`, `unknown-provider` or `no-credential`; a wake of a project that no longer exists MUST do nothing. The composition root SHALL wire the orchestrator pool's model source (the `orchestrator-providers` capability) built with the isolated auth context.

#### Scenario: Two projects with different models
- **WHEN** projects `p1` and `p2` use models `acme/router-1` and `acme/router-2` and both are woken
- **THEN** each conversation runs with its own project's model

#### Scenario: Model and effort are configured
- **WHEN** project `p1` with orchestrator model `pi-ai`/`acme/router-1` is woken and the fake source serves it
- **THEN** the conversation runs with model `acme/router-1` and thinking level `low`

#### Scenario: Turn limit
- **WHEN** the scripted model keeps calling `get_status` without answering
- **THEN** the run ends after 20 tool rounds and its unrouted messages are routed `reply` with reason `orchestrator run failed`

#### Scenario: Removed project
- **WHEN** a project is removed and a relay for it arrives
- **THEN** nothing is submitted and no conversation is created

#### Scenario: Model change applies at the next wake
- **WHEN** the project's orchestrator model is changed between two wakes
- **THEN** the second wake runs with the new model

#### Scenario: App wiring before providers exist
- **WHEN** the app container has no registered orchestrator provider and no pool model, and its resolved orchestrator model source checks `pi-ai`/`anthropic/claude-opus-5`
- **THEN** the model source answers `not-in-pool`

#### Scenario: App wiring uses the orchestrator pool
- **WHEN** the app container has custom provider `local` with auth `none` serving pool model `local/m-1`, built-in provider `anthropic` without a stored key serving pool model `anthropic/claude-opus-5`, project `p1` uses `pi-ai`/`local/m-1` and project `p2` uses `pi-ai`/`anthropic/claude-opus-5`, and both projects are woken
- **THEN** the model source answers ready for the first project and `no-credential` for the second



## ADDED Requirements

### Requirement: Eligible models regardless of slots
The model pools SHALL list, for a role and the frontier setting, the models that meet every condition of "Candidates for a decision" except the free slot, as `ModelCandidate` values in the same order. Both lists MUST come from one rule, so the models of "Candidates for a decision" are always part of this one. For role `orchestrator` the list SHALL be empty.

#### Scenario: Busy model is still eligible
- **WHEN** the only slot of model `deep-1` is held and both lists are read for role `implementer`
- **THEN** the candidates leave `deep-1` out and the eligible models hold it

#### Scenario: Disabled model is in neither list
- **WHEN** a model is disabled, or its agent's last check failed
- **THEN** neither list holds it

## MODIFIED Requirements

### Requirement: Session decision
Launching a session SHALL ask the global decider list for model and effort with the eligible candidates of the session's role, the efforts the candidates offer, the project's mode, frontier switch and `allowTierDown` setting, and a rules fallback computed by the `decider-rules` session rules from the same candidates and the same `allowTierDown`, run only when the list calls it. Model and effort SHALL come only from the decider list or its rules fallback, and the model MUST NOT change for the life of the session. The chosen effort MUST be clamped to the model's offered efforts. The session SHALL store the id of the decision record that chose its model and effort, and a launch waiting for a slot SHALL ask the decider list once. A launch without any eligible candidate, or whose decision ends in `no-candidate`, SHALL stay `pending`.

#### Scenario: Decider picks the model
- **WHEN** a scout session is launched with two eligible candidates and the scripted decider answers the second with effort `medium`
- **THEN** the agent session is created on the second model with effort `medium`

#### Scenario: Decision is linked to the session
- **WHEN** a session is launched and the decider list records decision `d-1`
- **THEN** the stored session carries decision id `d-1`, and a restart resumes it on the same model and effort without asking the decider list

#### Scenario: Every decider fails
- **WHEN** every decider entry times out
- **THEN** the session is created with the rules decision

#### Scenario: No candidate keeps the session pending
- **WHEN** a session is launched while no model is eligible for its role, and a model becomes eligible and a slot frees
- **THEN** the session stays `pending` until then, and is created afterwards

#### Scenario: Empty tier keeps the session pending
- **WHEN** `allowTierDown` is off, the decider's tier has no candidate and the rules find none in their tier either
- **THEN** the session stays `pending` and the decision with error `no-candidate` is recorded

#### Scenario: Tier down setting reaches the decision
- **WHEN** a project has `allowTierDown` on and a session is launched
- **THEN** the decider list and the rules fallback both receive `allowTierDown` `true`

#### Scenario: Effort is clamped
- **WHEN** the decider answers `max` for a model offering `low` to `xhigh`
- **THEN** the session is created with `xhigh`

## ADDED Requirements

### Requirement: Request dialog wiring
The composition root SHALL register the item source of the dialog kind `request` over the requests service and the `EventBus`.

#### Scenario: Request dialog resolves
- **WHEN** the container is built with fakes, a question citing a requirement is opened through the resolved requests service, and its `request` item is watched
- **THEN** the source loads it with the ask as title, signals when the requirement gets a new version, and its version then differs

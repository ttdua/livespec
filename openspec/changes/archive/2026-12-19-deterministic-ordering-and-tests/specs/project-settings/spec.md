## MODIFIED Requirements

### Requirement: Listing projects
Listing projects SHALL return every stored project with its current settings, ordered by creation time and then by id, and an empty list when none exist. Projects created at the same instant SHALL list in the order they were created, because system ids follow creation order.

#### Scenario: Projects are listed in creation order
- **WHEN** projects for `github.com/acme/api` and then `github.com/acme/web` are added
- **THEN** listing returns both, `acme/api` first, each with its current settings version

#### Scenario: Projects created in the same instant
- **WHEN** projects for `github.com/acme/api` and then `github.com/acme/web` are added under a clock that returns one instant, with the system `IdGenerator`
- **THEN** listing returns `acme/api` first

#### Scenario: Empty list
- **WHEN** projects are listed on an empty database
- **THEN** the result is an empty list

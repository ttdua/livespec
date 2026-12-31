## ADDED Requirements

### Requirement: Preview of change names
The service SHALL answer, for a project and a list of base names in creation order, the names that creating changes with them in that order would give now, by the rule of "Change names", an earlier name of the list counting as taken. It MUST store nothing and reserve nothing.

#### Scenario: Names in creation order
- **WHEN** the project has `rate-limit` and the names of `rate-limit`, `per-ip-cap` and `rate-limit` are previewed
- **THEN** the answer is `rate-limit-2`, `per-ip-cap` and `rate-limit-3`, and creating changes with those bases in that order gives the same names

#### Scenario: Preview reserves nothing
- **WHEN** the name of `audit-log` is previewed twice
- **THEN** both answers are `audit-log` and the project has no new change

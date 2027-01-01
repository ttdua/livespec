## ADDED Requirements

### Requirement: Preview of change names
The service SHALL answer, for a project and a list of base names in creation order, the names that creating changes with them in that order would give now, by the rule of "Change names", an earlier name of the list counting as taken. It MUST store nothing and reserve nothing.

#### Scenario: Names in creation order
- **WHEN** the project has `rate-limit` and the names of `rate-limit`, `per-ip-cap` and `rate-limit` are previewed
- **THEN** the answer is `rate-limit-2`, `per-ip-cap` and `rate-limit-3`, and creating changes with those bases in that order gives the same names

#### Scenario: Preview reserves nothing
- **WHEN** the name of `audit-log` is previewed twice
- **THEN** both answers are `audit-log` and the project has no new change

## MODIFIED Requirements

### Requirement: Creating a change
Creating a change SHALL take a project id, a base name, a priority (default `normal`), `dependsOn` (default empty), an optional `followUpOf`, a context package (a non-empty markdown `summary`, a list of reference strings and an optional list of notes), an optional `shapingId` and an optional idempotency key, validate the whole input, and store the change not started with its creation time. Every problem MUST be reported in one `invalid-change` error whose `details.issues` lists dotted field paths and messages. Each `dependsOn` entry MUST be an existing change of the same project (`dependency-not-found` otherwise), and `followUpOf` MUST name a change of the same project (`follow-up-not-found`) that is closed (`follow-up-not-closed`). A repeated idempotency key in the same project MUST return the change created with it and create nothing. The change, its timeline row and the board version bump MUST be written in one transaction, and `change.created` (with `shapingId` when given) SHALL be published after commit.

#### Scenario: New change is not started
- **WHEN** a change is created with base `rate-limit` and no priority
- **THEN** it is stored not started with priority `normal`, its timeline has one `created` row, and one `change.created` event with its id and name is published

#### Scenario: Repeated idempotency key
- **WHEN** a change is created twice with key `shaping:s-1:0`
- **THEN** both calls return the same change and only one change and one event exist

#### Scenario: Unknown dependency
- **WHEN** a change is created with `dependsOn` naming a change id that does not exist in the project
- **THEN** the result is `dependency-not-found` and nothing is stored

#### Scenario: Notes given at creation
- **WHEN** a change is created with the note `Keep the X header` in its context package and is started
- **THEN** the context Input delivered to the main session contains that note

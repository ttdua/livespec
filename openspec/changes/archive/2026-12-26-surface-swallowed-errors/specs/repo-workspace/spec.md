## ADDED Requirements

### Requirement: Failed clone progress reports
A progress consumer that throws MUST NOT stop the clone and SHALL be logged as one warning per clone, with the error name only. A progress event that cannot be built SHALL be logged as a warning with the project id, and the later ones SHALL still be published.

#### Scenario: Throwing progress consumer
- **WHEN** the consumer of a clone's progress throws on every report
- **THEN** the clone succeeds and one warning is logged

#### Scenario: Failed progress event
- **WHEN** building one progress event of a clone throws
- **THEN** the clone succeeds, one warning names the project, and the next progress event is published

### Requirement: Failed clean-up of a clone
When a clone was cancelled or failed and what it wrote cannot be removed, the result of the clone SHALL stay the one of the cancellation or failure, and one warning with the error code and without a path SHALL be logged.

#### Scenario: Cancelled clone cannot be removed
- **WHEN** a clone is cancelled and removing its target folder fails
- **THEN** the result is `failed` with `details.cancelled` true, `project.clone-finished` has outcome `cancelled`, and one warning holds the error code

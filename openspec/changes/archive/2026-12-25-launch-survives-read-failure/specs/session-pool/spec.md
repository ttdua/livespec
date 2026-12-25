## ADDED Requirements

### Requirement: Failed attempt keeps the request
When an attempt to serve a waiting launch throws before the launch holds a slot, or an attempt to serve a waiting wake throws before an Input was handed over, the pool SHALL keep the request waiting and serve it again as any waiting request. A slot the wake took MUST be released. A delivery that reports its failure instead of throwing is not covered.

#### Scenario: Settings read fails once
- **WHEN** reading the project settings throws once while a launch is tried, and `change.resumed` is then published for another change
- **THEN** the session is created without a restart

#### Scenario: Offer read fails once
- **WHEN** reading the eligible models throws once while a launch is tried, and `change.resumed` is then published for another change
- **THEN** the session is created without a restart

#### Scenario: Decided launch survives a failed read
- **WHEN** a launch was decided and found no free slot, reading the project settings throws once at its next attempt, and the scheduler runs again with a free slot
- **THEN** the session is created and the decider list was asked once

#### Scenario: Wake survives a failed slot request
- **WHEN** a `signal` is enqueued for an idle session, the slot request of its wake throws once, and the scheduler runs again
- **THEN** the Input is delivered once, and one warning with the session id, the kind `wake` and the error name was logged

#### Scenario: Wake survives a failure after its slot
- **WHEN** a `signal` is enqueued for an idle session, reading its queued Inputs throws once after the wake took its slot, and the scheduler runs again
- **THEN** no slot is held after the failed attempt, and the Input is then delivered once

### Requirement: Failed attempts do not loop
An attempt that throws as in "Failed attempt keeps the request" MUST NOT cause another one by itself: within one scheduler run the request SHALL be tried again only after the run finished another request or was asked to run again meanwhile. It MUST NOT keep other waiting requests from being tried. Each such attempt SHALL be logged as a warning with the session id, the kind of request and the error name, without the error message. The request of a stopped session MUST NOT be tried again.

#### Scenario: Lasting failure is tried once per run
- **WHEN** reading the project settings always throws, one launch waits and the scheduler runs once
- **THEN** the launch is tried once in that run, one warning with the session id, the kind `launch` and the error name is logged without the error message, and the session stays `pending`

#### Scenario: Failed request does not hold up the others
- **WHEN** two launches wait, every attempt of the one first in service order throws, and the scheduler runs
- **THEN** the other launch is served in that run, and the first one is tried once more after it

#### Scenario: Stopped session is not tried again
- **WHEN** every attempt of a launch throws, its session is stopped, and the scheduler runs again
- **THEN** the launch is not tried and the session is `closed`

### Requirement: Launch failure after its slot is final
A launch that fails after its slot was taken MUST NOT be tried again, and its session SHALL end as `failed` when that state can be stored.

#### Scenario: Failure after the slot ends the launch
- **WHEN** planning the session's MCP servers throws once after the launch took its slot, and the scheduler runs again
- **THEN** the session is `failed`, `session.ended` with reason `failed` is published once, no slot is held and the launch is not tried again

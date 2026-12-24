## MODIFIED Requirements

### Requirement: Workflow facts
The module SHALL keep, in the transaction that records the event, a fact with the event's id and instant for: change created, phase entered, merged and abandoned; request opened and the end of its waiting; `review.finished`; `unit.attempt-finished`; `decider.decided`. The same event twice MUST keep one fact; a request's waiting SHALL end at the first of its answer, its withdrawal and, for a `shaping-review` request, its Request changes, which closes it; Request changes on any other request MUST NOT end its waiting. The end of a request never seen opened SHALL be ignored. Metrics SHALL select facts by instant, requests by their opening instant.

#### Scenario: Fact commits with its event
- **WHEN** a unit of work records `change.merged` and then throws
- **THEN** no merged fact exists for that change

#### Scenario: Same event once
- **WHEN** the same `review.finished` event and the same `unit.attempt-finished` event are each projected twice
- **THEN** findings per review counts the review once and rounds per unit counts the attempt once

#### Scenario: Answer closes the request fact
- **WHEN** `request.opened` at 10:00 and `request.answered` at 10:20 are recorded for one request
- **THEN** that request's fact has a waiting time of 20 minutes

#### Scenario: Closed review and withdrawal end the waiting
- **WHEN** a `shaping-review`, a `define-gate` and a `question` are opened at 10:00, changes are requested on the first two at 10:20, and the question is withdrawn at 10:30
- **THEN** the review waited 20 minutes, the question 30 minutes, and the Define gate is still open

### Requirement: Time per phase and waiting
Workflow metrics SHALL report the time spent per phase kind, from a phase entry to the next phase entry, the merge or the abandonment of the change, or the current instant when still open, and the time waiting for the user, from each request opened to the end of its waiting (see "Workflow facts"), with the number and age of requests still open.

#### Scenario: Time per phase
- **WHEN** a change enters `plan` at 10:00, `build` at 11:00 and merges at 14:00
- **THEN** `plan` took 1 hour and `build` 3 hours

#### Scenario: Open phase runs to now
- **WHEN** a change entered `review` at 10:00, is neither merged nor abandoned, and now is 13:00
- **THEN** `review` took 3 hours so far

#### Scenario: Open request ages
- **WHEN** a request opened at 09:00 is unanswered at 12:00
- **THEN** waiting reports one open request aged 3 hours

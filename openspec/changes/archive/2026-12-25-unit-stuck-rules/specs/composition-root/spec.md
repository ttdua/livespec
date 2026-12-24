## MODIFIED Requirements

### Requirement: Units answer recovery wiring
The effects dispatcher SHALL have a contribution of the units module for the kind `units.resume`. The `RequestAnswers` port of the units service SHALL read the requests repository on the store, and SHALL report a request whose row cannot be read without failing the others. The units service SHALL withdraw a Stuck request through the requests module's in-transaction operations. At app start the composition root SHALL subscribe the units service to its events, those of the reviews of a change included, and run its `resumeAnswers` before it starts the effects dispatcher.

#### Scenario: Stuck answer missed before a stop is applied at start
- **WHEN** a unit's Stuck request is answered `continue` in a container without the units subscriptions, that container stops, and a new one runs the units start step
- **THEN** the unit is not stuck

#### Scenario: Budget restarts before the answer is replayed
- **WHEN** `composeApp` starts on a database with a missed `continue` answer and its pending `requests.input` effect
- **THEN** the budget restart is stored before the `answer` Input

#### Scenario: New finding after an ended stuck episode
- **WHEN** a test wires the container with a budget of one round, `form` finishes green, a finding on it is opened and `form` is dispatched, the finding is closed, a second finding is opened and `form` is dispatched again
- **THEN** the first Stuck request is withdrawn, one Stuck request of `form` is waiting, and after it is answered `continue` a dispatch of `form` runs round 1

#### Scenario: Unreadable request row at start
- **WHEN** a unit's Stuck request was answered `continue` and an amendment of the change was answered `reject`, both without the units subscriptions, the stored state of the amendment request is damaged, and the units start step runs in two containers one after the other
- **THEN** the unit is not stuck, the amendment is still pending, and one `units.resume` effect is stored; once the row is repaired and the effects run, the amendment is rejected

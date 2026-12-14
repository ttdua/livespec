## ADDED Requirements

### Requirement: Decider tuning wiring
The composition root SHALL bind the decider tuning service built from the decider store, a `QualitySignals` adapter over the usage reports' workflow metrics (all projects, the time span given), the `Clock`, `IdGenerator`, `EventBus`, `Logger` and `Tracer`. At app start it SHALL seed the tuning targets and policy with the decider parameters and subscribe the service to `decider.decided`; disposal SHALL remove the subscription and await the tuning queue's `idle()` before the store is closed. Tests SHALL run the same wiring with fakes.

#### Scenario: Decision triggers a tuning step
- **WHEN** the app is composed with fakes, a session decision is published and the tuning service's `idle()` is awaited
- **THEN** one tuning step ran and a span `deciders.tune` is recorded

#### Scenario: Seeded at start
- **WHEN** the app starts on an empty store
- **THEN** the tuning targets and policy hold their seed values

#### Scenario: Disposal removes the subscription
- **WHEN** the app is disposed and a `decider.decided` event is then published on the bus
- **THEN** no tuning step runs

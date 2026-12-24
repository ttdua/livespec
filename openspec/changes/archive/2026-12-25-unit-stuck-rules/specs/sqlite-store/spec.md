## ADDED Requirements

### Requirement: Rearming an effect
Inside a unit of work the caller SHALL be able to rearm an effect by its idempotency key. A new key SHALL be stored like an enqueued effect. A stored effect that is not pending SHALL become pending and due immediately, with the given kind and payload, no failures and no last error. A pending effect SHALL stay unchanged. The operation SHALL report whether it stored or rearmed the effect.

#### Scenario: Unknown key is stored
- **WHEN** an effect with a new key is rearmed and the unit commits
- **THEN** the outbox holds one pending effect with that kind, payload and key, due immediately

#### Scenario: Finished effect runs again
- **WHEN** a `done` effect and a `failed` effect are rearmed with new payloads and the dispatcher processes due effects
- **THEN** each handler is called once with the new payload, the outbox holds no further effect, and a failure of it counts as the first

#### Scenario: Pending effect keeps its schedule
- **WHEN** an effect waits for its second attempt and is rearmed
- **THEN** the operation reports no change, and the effect keeps its payload, failure count and next attempt time

#### Scenario: Rolled-back rearm changes nothing
- **WHEN** a unit rearms a `done` effect and then throws
- **THEN** the effect is still `done`

### Requirement: Rearming a running effect
An effect rearmed while its handler runs SHALL be performed again. The outcome of the run in progress MUST NOT mark it done or count as a failure of the rearmed effect.

#### Scenario: Effect rearmed while it runs
- **WHEN** an effect is rearmed while its handler runs, and the handler then succeeds
- **THEN** the effect is performed once more and is then `done`

#### Scenario: Running effect fails after it was rearmed
- **WHEN** an effect is rearmed while its handler runs, and the handler then throws
- **THEN** the effect is pending and due immediately with no failure counted

## MODIFIED Requirements

### Requirement: Transaction helper with event collection
The store SHALL provide a transaction helper that runs a unit of work in one database transaction. In the unit the caller can run queries, record domain events, record app events (`AppEvent` from `@livespec/contracts`), enqueue effects and rearm them. On completion the transaction SHALL commit and the helper SHALL return the unit's result, the recorded domain events in recording order, the recorded app events in recording order as a separate list, and the effects the unit newly added to the outbox or rearmed. The app event channel MUST accept only app events, and the domain event channel of a unit typed with `DomainEvent` MUST NOT accept app events. When the unit throws, the transaction SHALL roll back, the error SHALL be rethrown, and the recorded domain and app events MUST NOT be exposed. The store SHALL let a caller attach projectors to a database handle; attaching again appends after those already attached. After the unit of work returns and before commit, the helper SHALL call every projector attached to its handle, in attach order, with the unit's transaction and all domain events the unit recorded in recording order. It SHALL skip the projectors when the unit recorded no domain event. Projectors MUST NOT receive app events. A projector that throws SHALL roll the transaction back like a throwing unit.

#### Scenario: Committed work returns events
- **WHEN** a unit of work inserts a row, records two events and returns a value
- **THEN** the row is stored and the helper returns that value and both events in recording order

#### Scenario: Committed work returns app events separately
- **WHEN** a unit of work records a domain event, then two app events, and commits
- **THEN** the helper returns the domain event in its events and both app events, in recording order, in its app events

#### Scenario: Committed work lists its new effects
- **WHEN** a unit of work enqueues one new effect and one effect whose idempotency key is already reserved, and commits
- **THEN** the helper's result lists only the newly added effect

#### Scenario: Rolled-back work discards writes and events
- **WHEN** a unit of work inserts a row, records an event and then throws
- **THEN** the helper rethrows the same error, the row is not stored, and nothing recorded in the unit (events or effects) is observable afterwards

#### Scenario: Rolled-back work publishes no app event
- **WHEN** a unit of work records an app event and then throws, inside a caller that publishes the helper's app events with `publishAfterCommit` after it returns
- **THEN** the helper rethrows the same error, no app event is observable afterwards, and a subscriber to that app event type receives nothing

#### Scenario: Committed app event reaches its subscriber
- **WHEN** a unit of work records an app event and commits, and the caller publishes the returned app events with `publishAfterCommit`
- **THEN** a subscriber to that app event type receives the event

#### Scenario: App events do not reach projectors
- **WHEN** a projector is attached and a unit records only an app event and commits
- **THEN** the projector is not called

#### Scenario: Channels cannot be mixed up
- **WHEN** a unit typed with `DomainEvent` passes an app event to its domain event channel, or passes a domain event to its app event channel
- **THEN** the typecheck fails

#### Scenario: Projectors run before commit
- **WHEN** a projector that inserts one row per event is attached to the database handle and a unit records two events and commits
- **THEN** the projector was called once with both events in recording order through the unit's transaction, and both of its rows are stored

#### Scenario: Failing projector rolls back the unit
- **WHEN** an attached projector throws while a unit that inserted a row commits
- **THEN** the helper rethrows the projector's error, and neither the unit's row nor any projector row is stored

#### Scenario: No events, no projector call
- **WHEN** a projector is attached and a unit records no event
- **THEN** the projector is not called

#### Scenario: Attaching twice appends
- **WHEN** projector A and then projector B are attached to one handle in two calls and a unit records an event
- **THEN** A is called before B

#### Scenario: Projectors are per handle
- **WHEN** a projector is attached to one database handle and a unit runs on another handle
- **THEN** the projector is not called

#### Scenario: Committed work lists its rearmed effects
- **WHEN** a unit of work rearms one `done` effect and one pending effect, and commits
- **THEN** the helper's result lists only the effect that was `done`

### Requirement: Effect dispatch after commit
The store SHALL provide an effect dispatcher that performs due pending effects one at a time, outside any transaction, calling the handler for the effect's kind with its payload and idempotency key. An effect SHALL be marked running before its handler runs and done after it succeeds; a done effect MUST NOT run again unless it is rearmed (see "Rearming an effect"). Delivery SHALL be at least once: recovery at start MUST return effects left running to pending. Time SHALL come from an injected clock.

#### Scenario: Committed effect is performed once
- **WHEN** an effect is committed and the dispatcher processes due effects twice
- **THEN** the handler for its kind is called exactly once with its payload and idempotency key, and the effect is done

#### Scenario: Due effects run one at a time in order
- **WHEN** two effects are due and the dispatcher processes due effects with handlers that record when they start and finish
- **THEN** the older effect's handler finishes before the newer effect's handler starts

#### Scenario: Interrupted effect is resumed
- **WHEN** the dispatcher recovers on a database that holds an effect in the running state
- **THEN** that effect becomes pending and is performed by the next processing of due effects

#### Scenario: Effect not yet due is left alone
- **WHEN** the dispatcher processes due effects while an effect's next attempt time is later than the clock's current time
- **THEN** that effect's handler is not called

### Requirement: Effect retries and failure reporting
A throwing or missing handler SHALL count as a consecutive failure, with its error message stored, unless the effect was rearmed during that run (see "Rearming a running effect"). After the first and second consecutive failure the effect SHALL return to pending, due after an exponential backoff delay (base delay doubled per further failure, capped). After the third it SHALL be marked failed, MUST NOT be attempted again unless it is retried on request or rearmed, and SHALL be reported to the failure listener.

#### Scenario: Failing effect is retried with backoff
- **WHEN** a handler throws on its first two attempts and succeeds on the third, and the clock advances past each next attempt time
- **THEN** the second attempt is not due before the base delay has passed, the third attempt is not due before twice the base delay has passed after the second failure, and the effect is done after the third attempt

#### Scenario: Backoff delay is capped
- **WHEN** the backoff delay is computed for a failure count whose doubled delay exceeds the maximum delay
- **THEN** the delay equals the maximum delay

#### Scenario: Effect is reported after three failures in a row
- **WHEN** a handler throws on three consecutive attempts
- **THEN** the effect is failed with the last error message, the failure listener is called once with its kind, idempotency key and last error, and further processing of due effects does not call the handler again

#### Scenario: Effect without a handler is surfaced
- **WHEN** a committed effect has a kind with no registered handler and is processed three times, with the clock advanced past each next attempt time
- **THEN** the effect is failed with an error naming the missing kind and the failure listener is called

### Requirement: Commit listeners
The store SHALL let a caller attach a commit listener with an error callback to a database handle and detach it. After a unit commits, the transaction helper SHALL call the handle's listeners in attach order with the effects the unit newly added or rearmed, and MUST NOT call them when there are none or it rolled back. A listener's error SHALL go to its error callback and MUST NOT fail the helper or skip other listeners. Effects enqueued outside the helper notify no listener.

#### Scenario: Listener receives the new effects after commit
- **WHEN** a listener is attached and a unit enqueues one new effect and one effect whose key is already reserved, and commits
- **THEN** the listener is called once, after the commit, with only the new effect

#### Scenario: No new effect, no call
- **WHEN** a listener is attached and a unit records events but enqueues no new effect, and in a second case a unit enqueues an effect and then throws
- **THEN** the listener is not called

#### Scenario: Throwing listener does not fail the unit
- **WHEN** listeners A and B are attached, A throws, and a unit enqueuing one effect commits
- **THEN** the helper returns the unit's result, A's error callback receives the error and B is called

#### Scenario: Listeners run in attach order
- **WHEN** listeners A and then B are attached and a unit enqueuing one effect commits
- **THEN** A is called before B

#### Scenario: Detached listener is not called
- **WHEN** a listener is attached, detached, and a unit enqueuing one effect commits
- **THEN** the listener is not called

#### Scenario: Listeners are per handle
- **WHEN** a listener is attached to one database handle and a unit enqueuing one effect runs on another handle
- **THEN** the listener is not called

#### Scenario: Listener receives a rearmed effect
- **WHEN** a listener is attached and a unit rearms a `done` effect and commits
- **THEN** the listener is called once with that effect

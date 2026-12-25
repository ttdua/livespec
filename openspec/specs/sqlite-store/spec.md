# sqlite-store Specification

## Purpose

Defines `@livespec/store`, the persistence foundation of the livespec workbench: one SQLite file opened through Kysely on `bun:sqlite` with WAL, foreign keys and immediate transactions; migrations contributed by each module and run in one global order; a transaction helper that exposes domain events only after commit; an effects outbox that performs work after commit with idempotency keys, retries with backoff and failure reporting; coexistence with pi-durable in the same file; and a temporary database per test.

## Requirements

### Requirement: Store connection
The `@livespec/store` package SHALL open one SQLite database file through `bun:sqlite`, creating the file when it does not exist, and expose it as a Kysely instance built with `kysely-bun-sqlite-dialect`. Before the first query the connection MUST have the journal mode WAL, foreign key enforcement on and a busy timeout of at least 5000 ms. Transactions opened by the store MUST take the write lock when they begin (`BEGIN IMMEDIATE`). Closing the store SHALL close the underlying file handle.

#### Scenario: New file is created with the required settings
- **WHEN** the store is opened on a path where no file exists
- **THEN** the file is created and the connection reports journal mode `wal`, `foreign_keys` 1 and a `busy_timeout` of at least 5000

#### Scenario: Foreign keys are enforced
- **WHEN** a row referencing a missing parent row is inserted into a table with a foreign key
- **THEN** the insert fails with a foreign key constraint error

#### Scenario: Transaction holds the write lock from its start
- **WHEN** a store transaction has begun but not yet run any statement, and a second connection to the same file tries to write with no busy timeout
- **THEN** the second connection's write fails with a busy error until the transaction ends

#### Scenario: Closed store releases the file
- **WHEN** the store is closed
- **THEN** further queries through it fail and the file can be deleted

### Requirement: Module migrations
Each module SHALL contribute its schema as a named set of Kysely migrations defined in code. The store SHALL run the migrations of all given modules through one `kysely/migration` migrator, in one global order given by the migration names, on fresh and on existing databases. The store's own tables SHALL be delivered as a module set named `store`.

#### Scenario: Fresh database is migrated
- **WHEN** migrations from two modules run on a new empty database
- **THEN** every migration of both modules is applied in ascending name order and the result lists each one as applied

#### Scenario: Existing database gets only new migrations
- **WHEN** migrations run on a database where an earlier set of migrations was already applied, and the module sets now contain one additional migration with a later name
- **THEN** only the additional migration is applied, previously applied migrations are not run again, and existing rows remain

#### Scenario: Re-running on an up-to-date database changes nothing
- **WHEN** migrations run twice with the same module sets
- **THEN** the second run applies no migration and succeeds

#### Scenario: Failing migration stops the run
- **WHEN** a migration throws while being applied
- **THEN** the run fails with that error and the failing migration is not recorded as applied

### Requirement: Migration names
Every migration name MUST have the form `<YYYYMMDDHHmm>_<module>_<description>`, where `<module>` is the name of the set that contains it, and MUST be unique across sets. Module names MUST consist of lowercase letters and digits, starting with a letter, and descriptions of lowercase letters, digits and underscores. Before running any migration the store MUST reject a name that breaks either rule, with an error naming that migration.

#### Scenario: Malformed migration name is rejected
- **WHEN** a module set contains a migration whose name does not match `<YYYYMMDDHHmm>_<module>_<description>` or whose module part differs from the set's name
- **THEN** migration fails with an error naming that migration and no migration of any set is applied

#### Scenario: Duplicate migration name is rejected
- **WHEN** two module sets contain a migration with the same name
- **THEN** migration fails with an error naming that migration and no migration of any set is applied

### Requirement: Composed database type
The store SHALL export the TypeScript table interfaces of its own module, and its functions SHALL accept a Kysely instance whose database type is any intersection of module table interfaces that includes the tables they use, so that the application composes one `Database` type from all modules and each module's code can be given that instance.

#### Scenario: Composed database type is accepted
- **WHEN** a program type-checks code that composes the store's table interfaces with another module's table interfaces into one database type and passes that Kysely instance to the store's transaction helper and to a function typed with only the other module's tables
- **THEN** type checking succeeds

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

### Requirement: Effects outbox storage
The store SHALL keep an outbox of effects: work decided inside a transaction and performed after it commits. Enqueuing an effect SHALL write it to the outbox inside the caller's transaction, with a kind, a JSON payload and a caller-supplied idempotency key, in the pending state and due immediately.

#### Scenario: Effect is stored with the transaction
- **WHEN** a unit of work enqueues an effect and commits
- **THEN** the outbox contains one pending effect with that kind, payload and idempotency key

#### Scenario: Effect in a rolled-back transaction never runs
- **WHEN** a unit of work enqueues an effect and then throws, and the dispatcher then processes due effects
- **THEN** the outbox contains no such effect and its handler is never called

### Requirement: Effect idempotency keys
An idempotency key SHALL stay reserved for as long as its effect is in the outbox, whatever its state. Enqueuing an effect whose key is reserved MUST NOT create a second effect and MUST NOT fail; the enqueue operation SHALL report that the effect was not added.

#### Scenario: Duplicate idempotency key is ignored
- **WHEN** an effect is enqueued with an idempotency key that an existing effect already has
- **THEN** the outbox still holds exactly one effect with that key and the enqueue reports that nothing was added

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

### Requirement: Dispatcher scheduling
Once started, the dispatcher SHALL process due effects without a manual call: when woken after a commit that enqueued effects, and again when the earliest pending effect becomes due. A stopped dispatcher MUST NOT process effects.

#### Scenario: Started dispatcher performs effects without a manual call
- **WHEN** the dispatcher is started, an effect is committed and the dispatcher is woken
- **THEN** the effect's handler is called and the effect becomes done without any explicit call to process due effects

#### Scenario: Start recovers and performs interrupted effects
- **WHEN** the dispatcher is started on a database holding an effect in the running state
- **THEN** that effect's handler is called and the effect becomes done

#### Scenario: Retry is performed when it becomes due
- **WHEN** a started dispatcher's handler fails once and time advances past the effect's next attempt time, with no wake call
- **THEN** the handler is called again

#### Scenario: Stopped dispatcher performs nothing
- **WHEN** the dispatcher is stopped and an effect is then committed
- **THEN** its handler is not called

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

### Requirement: Retry of failed effects
A failed effect SHALL be retryable on request, which returns it to pending with its failure count reset. A retry request for an effect that does not exist or is not failed SHALL change nothing and report that no effect was retried.

#### Scenario: Failed effect is retried on request
- **WHEN** a failed effect is retried on request and the dispatcher processes due effects with a handler that now succeeds
- **THEN** the handler is called and the effect is done

#### Scenario: Retry of an effect that is not failed changes nothing
- **WHEN** a retry is requested for a pending effect or for an unknown effect id
- **THEN** no effect changes and the request reports that nothing was retried

### Requirement: Shared file with pi-durable
The store's database file SHALL be usable by pi-durable at the same time: pi-durable opens the same path through `node:sqlite` with table prefix `pi_`, and application tables and pi-durable tables MUST coexist in the file without either side failing to open, migrate or write.

#### Scenario: Both table sets coexist and persist
- **WHEN** the store is opened and migrated, pi-durable storage is opened on the same file with prefix `pi_`, both write data, both are closed and both are reopened
- **THEN** the file contains the application tables and the `pi_` tables, the data written by each side is readable, and every table created by pi-durable starts with `pi_`

### Requirement: Temporary test database
The store SHALL provide a test helper that creates a new database file in a new temporary directory, runs the given module migrations on it and returns the opened store. Disposing the helper's result SHALL close the store and remove the temporary directory. Two databases created by the helper MUST NOT share any data.

#### Scenario: Each test gets an isolated database
- **WHEN** two test databases are created and a row is inserted into one
- **THEN** the other does not contain that row

#### Scenario: Disposal removes the database
- **WHEN** a test database is disposed
- **THEN** its temporary directory no longer exists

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

### Requirement: Outbox prune
The store SHALL provide an outbox prune that sets the payload to the JSON value `null` and clears the last error of every `done` effect last updated before a given instant, keeping its row, state and idempotency key, and MUST leave effects in every other state unchanged; it SHALL return how many effects it changed.

#### Scenario: Old done effects lose their payload and keep their key
- **WHEN** `done` effects were last updated 8 days ago, exactly 7 days ago and 6 days ago, a `failed` effect and a `pending` effect were last updated 8 days ago, and the prune runs with the instant 7 days before now
- **THEN** the prune reports 1, the `done` effect of 8 days ago has payload `null` and no last error, and every other effect keeps its payload and last error

#### Scenario: Pruned key still blocks a second run
- **WHEN** a `done` effect was pruned and an effect with the same idempotency key is enqueued, and the dispatcher processes due effects
- **THEN** the enqueue reports that nothing was added, and no handler is called

### Requirement: Outbox retention task
The store SHALL provide an outbox retention task over a retention source (days), an injected clock and scheduler. It SHALL prune with now minus the retention when started and every 24 hours until stopped, reading the retention each run; a retention that is not a positive integer MUST fail the run unpruned. A failed run SHALL be logged at `warn` and MUST NOT stop later runs; stopping SHALL wait for a run in progress, and a stopped task MUST NOT run again.

#### Scenario: Retention repeats daily and reads the retention each run
- **WHEN** the retention task is started with a fake scheduler and a retention of 30 days, the retention changes to 1 day, and 24 hours pass
- **THEN** it ran twice, and the second run pruned `done` effects older than 1 day

#### Scenario: Failed run does not stop the retention
- **WHEN** the first retention run fails and 24 hours pass
- **THEN** the failure is logged at `warn` and the second run prunes

#### Scenario: Invalid retention prunes nothing
- **WHEN** the retention source answers 0, and in a second case -1, and the retention runs over a `done` effect last updated 8 days ago
- **THEN** the run is logged at `warn` and the effect keeps its payload

#### Scenario: Stop waits for the run and ends the task
- **WHEN** the retention task is stopped while a run is in progress, and 24 hours then pass
- **THEN** stopping resolves after that run finishes, and no further run starts

### Requirement: Failed effects listing
The store SHALL list the effects in state `failed`, newest failure first and then highest id first, each with its id, kind, idempotency key, last error and the time it failed. The listing MUST NOT return payloads.

#### Scenario: Failed effects are listed newest first
- **WHEN** effect `a` failed at 10:00, effect `b` failed at 11:00 and effect `c` is `done`
- **THEN** the listing returns `b` then `a`, each with its kind, key, last error and failure time, and no payload

#### Scenario: Retried effect leaves the listing
- **WHEN** a failed effect is retried on request
- **THEN** the listing no longer returns it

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

## ADDED Requirements

### Requirement: Application container at start-up
After it holds the single-instance lock and before it listens, the application SHALL build the app container through the composition root from its `AppConfig`, and SHALL serve requests with that container. A launch that finds a running instance MUST NOT build a container and MUST NOT open the database. If building the container fails, the application MUST release the instance, print the error on stderr, exit with status 1 and bind no port.

#### Scenario: First start creates the database and log
- **WHEN** the executable starts with a new data directory
- **THEN** `<data dir>/livespec.db` and `<data dir>/logs/livespec.log` exist while it runs

#### Scenario: Second launch does not open the database
- **WHEN** an instance is running and `livespec` is launched again with the same data directory
- **THEN** the second process builds no container and exits with status 0

#### Scenario: Container failure stops start-up
- **WHEN** building the container fails because the database path cannot be opened
- **THEN** the process prints the error, removes its instance file, exits with status 1 and no port is bound

## MODIFIED Requirements

### Requirement: Shutdown hooks
The application SHALL expose a registry where modules register named shutdown hooks. On the first SIGINT or SIGTERM it MUST stop accepting requests, run the hooks one at a time in registration order, log a failing hook and continue with the next, then dispose the app container (closing the store last), log a failing disposal and continue, emit `sveltekit:shutdown`, remove the instance file and exit with status 0. A second signal during shutdown MUST exit with status 1 at once. Registering a hook after shutdown has begun MUST fail.

#### Scenario: Hooks run in registration order
- **WHEN** hooks `a`, `b` and `c` are registered in that order and SIGINT or SIGTERM arrives
- **THEN** `a` completes before `b` starts and `b` completes before `c` starts, then the process exits with status 0

#### Scenario: A failing hook does not stop the others
- **WHEN** hook `b` throws during shutdown
- **THEN** the error is logged, `c` still runs, and the process exits with status 0

#### Scenario: Container is disposed after the hooks
- **WHEN** a hook is registered after the app container was built and SIGTERM arrives
- **THEN** the hook completes before the container's disposal starts, and the store is closed after every other app instance

#### Scenario: A failing disposal does not stop shutdown
- **WHEN** disposing the app container rejects during shutdown
- **THEN** the error is logged, `sveltekit:shutdown` is emitted, the instance file is removed and the process exits with status 0

#### Scenario: Second signal forces exit
- **WHEN** a hook is still running after the first signal and a second SIGINT or SIGTERM arrives
- **THEN** the process exits with status 1 at once

#### Scenario: Late registration fails
- **WHEN** a module registers a hook after shutdown has begun
- **THEN** the registration throws and the hook never runs

#### Scenario: Signal stops the executable
- **WHEN** the running executable receives SIGTERM
- **THEN** it stops accepting connections, its instance file is removed, and it exits with status 0
